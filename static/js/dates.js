// Turns every <time class="site-date"> from time_tag() (utils/display_dates.py) into "3d ago", with a
// tooltip showing the title's exact dates. Without JavaScript, the absolute date and title remain.
// The behaviour follows Tooltip.tsx in spideryarn/reading2, on the same positioning library.
(function () {
    const MINUTE = 60 * 1000;
    const HOUR = 60 * MINUTE;
    const DAY = 24 * HOUR;
    const OPEN_DELAY = 240;
    const CLOSE_DELAY = 150; // long enough for the pointer to cross the gap onto the tooltip

    // The calendar day in timeZone, as {y, m, d}
    function calendarDay(date, timeZone) {
        const parts = new Intl.DateTimeFormat('en', {
            timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
        }).formatToParts(date);
        const get = (type) => Number(parts.find((p) => p.type === type).value);
        return { y: get('year'), m: get('month'), d: get('day') };
    }

    // `datetime` is a <time datetime>: either a date alone, or a time with an offset.
    // Returns null for the future, where the absolute date is clearer.
    function relativeDate(datetime, now, timeZone) {
        const hasTime = datetime.includes('T');
        const then = new Date(datetime);
        if (hasTime) {
            const elapsed = now - then;
            if (elapsed <= -MINUTE) return null;
            if (elapsed < MINUTE) return 'just now';
            if (elapsed < HOUR) return Math.floor(elapsed / MINUTE) + 'm ago';
            if (elapsed < DAY) return Math.floor(elapsed / HOUR) + 'h ago';
        }
        // A date alone is parsed as midnight UTC, so reading it back in UTC gives the same date
        const a = calendarDay(then, hasTime ? timeZone : 'UTC');
        const b = calendarDay(now, timeZone);
        const days = Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / DAY);
        if (days < 0) return null;
        if (days === 0) return 'today';
        if (days === 1) return 'yesterday';
        if (days < 30) return days + 'd ago';
        const months = Math.max(1, (b.y - a.y) * 12 + b.m - a.m - (b.d < a.d ? 1 : 0));
        return months < 12 ? months + 'mo ago' : Math.floor(months / 12) + 'y ago';
    }

    if (typeof module !== 'undefined') { // tests/test_display_dates.py
        module.exports = { relativeDate };
        return;
    }

    const siteTimeZone = document.currentScript.dataset.timezone;
    const { computePosition, autoUpdate, offset, flip, shift } = window.FloatingUIDOM;

    // One tooltip, shared by every date on the page
    const tip = document.createElement('div');
    tip.className = 'date-tooltip';
    tip.setAttribute('aria-hidden', 'true'); // the button's label already says all of it
    tip.hidden = true;

    let current = null; // the button whose tooltip is open
    let openedByClick = false;
    let timer = null;
    let stopPositioning = null;

    function element(tag, className, text) {
        const el = document.createElement(tag);
        el.className = className;
        el.textContent = text;
        return el;
    }

    // Each line is "Monday 1 July 2024, 14:30 BST (UTC+01:00)", perhaps with "Label: " before it
    // and without the time if that isn't known
    function tooltipRow(line) {
        const [, label, date, time] = line.match(/^(?:(.*?): )?([^,]*)(?:, (.*))?$/);
        const row = element('div', 'date-tooltip-row', '');
        if (label) row.append(element('div', 'date-tooltip-label', label));
        row.append(element('div', 'date-tooltip-date', date));
        if (time) row.append(element('div', 'date-tooltip-time', time));
        return row;
    }

    function open(button, byClick) {
        clearTimeout(timer);
        openedByClick = byClick;
        if (current === button) return;
        close();
        current = button;
        tip.replaceChildren(...button.dataset.exact.split('\n').map(tooltipRow));
        tip.hidden = false;
        stopPositioning = autoUpdate(button, tip, async () => {
            const { x, y } = await computePosition(button, tip, {
                placement: 'top',
                middleware: [offset(8), flip({ padding: 10 }), shift({ padding: 10 })],
            });
            tip.style.left = x + 'px';
            tip.style.top = y + 'px';
        });
    }

    function close() {
        clearTimeout(timer);
        if (!current) return;
        stopPositioning();
        current = null;
        tip.hidden = true;
    }

    function closeSoon() {
        clearTimeout(timer);
        if (current && current.matches(':focus-visible')) return;
        timer = setTimeout(close, CLOSE_DELAY);
    }

    function makeButton(time) {
        const button = element('button', 'date-button', time.textContent);
        button.type = 'button';
        button.dataset.exact = time.title;
        button.dataset.absolute = time.textContent;
        time.removeAttribute('title'); // or the browser would show its own tooltip too
        time.replaceChildren(button);

        // Touch also fires pointerenter, but is handled by click
        button.addEventListener('pointerenter', (e) => {
            if (e.pointerType === 'touch') return;
            clearTimeout(timer);
            timer = setTimeout(() => open(button, false), OPEN_DELAY);
        });
        button.addEventListener('pointerleave', (e) => {
            if (e.pointerType !== 'touch') closeSoon();
        });
        button.addEventListener('focus', () => {
            if (button.matches(':focus-visible')) open(button, false);
        });
        button.addEventListener('blur', close);
        button.addEventListener('click', () => {
            if (current === button && openedByClick) close();
            else open(button, true);
        });
        return button;
    }

    function updateText(button) {
        const datetime = button.parentElement.getAttribute('datetime');
        const text = relativeDate(datetime, new Date(), siteTimeZone) || button.dataset.absolute;
        button.textContent = text;
        button.setAttribute('aria-label', text + '. ' + button.dataset.exact.replaceAll('\n', '. '));
    }

    function init() {
        const buttons = Array.from(document.querySelectorAll('time.site-date'), makeButton);
        if (!buttons.length) return;
        document.body.append(tip);
        buttons.forEach(updateText);

        tip.addEventListener('pointerenter', () => clearTimeout(timer));
        tip.addEventListener('pointerleave', closeSoon);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') close();
        });
        document.addEventListener('pointerdown', (e) => {
            if (current && !current.contains(e.target) && !tip.contains(e.target)) close();
        });
        // For tabs left open for days
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) buttons.forEach(updateText);
        });
    }

    init(); // the script is deferred, so the page has been parsed
})();
