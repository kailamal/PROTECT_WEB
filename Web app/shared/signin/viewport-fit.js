const signInPage = document.querySelector('.page');
const viewport = document.documentElement;
let fitFrame;

function fitSignInPage() {
    const availableHeight = viewport.clientHeight - 8;
    const setScale = scale => signInPage.style.setProperty('--page-scale', scale);

    setScale(1);
    if (signInPage.getBoundingClientRect().height <= availableHeight + 0.5) return;

    // Reflow at each scale because text wrapping and card columns can change.
    let lower = 0;
    let upper = 1;
    for (let attempt = 0; attempt < 10; attempt++) {
        const scale = (lower + upper) / 2;
        setScale(scale);
        if (signInPage.getBoundingClientRect().height <= availableHeight + 0.5) {
            lower = scale;
        } else {
            upper = scale;
        }
    }
    setScale(lower || upper);
}

function scheduleSignInFit() {
    cancelAnimationFrame(fitFrame);
    fitFrame = requestAnimationFrame(fitSignInPage);
}

viewport.classList.add('fit-sign-in');
fitSignInPage();
window.addEventListener('resize', scheduleSignInFit);
window.addEventListener('load', scheduleSignInFit, { once: true });

const signInContentObserver = new ResizeObserver(scheduleSignInFit);
signInContentObserver.observe(signInPage.querySelector('.story-main'));
signInContentObserver.observe(signInPage.querySelector('.sign-in-content'));
