// 1. Clean up the User-Agent Data (Client Hints)
const notElectron = b => !/electron/i.test(b.brand);
try {
    const real = navigator.userAgentData;
    if (real) {
        const brands = real.brands.filter(notElectron);
        const patched = {
            brands,
            mobile: real.mobile,
            platform: real.platform,
            getHighEntropyValues: hints =>
                real.getHighEntropyValues(hints).then(v => ({
                    ...v,
                    brands: (v.brands || []).filter(notElectron),
                    fullVersionList: (v.fullVersionList || []).filter(notElectron)
                })),
            toJSON: () => ({ brands, mobile: real.mobile, platform: real.platform })
        };
        Object.defineProperty(navigator, 'userAgentData', { get: () => patched, configurable: true });
    }
} catch { }

// 2. Spoof window.chrome (Google checks this)
try {
    if (!window.chrome) {
        Object.defineProperty(window, 'chrome', { value: { runtime: {} }, configurable: true });
    }
} catch { }

// 3. Hide WebDriver flag
try {
    if (navigator.webdriver) {
        Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
    }
} catch { }

// 4. Google OAuth Bypass: Fake a top-level window
// Google blocks OAuth in <webview> because window.opener is null. 
// We spoof it to return an empty object so Google thinks it's a normal window.
try {
    if (!window.opener) {
        Object.defineProperty(window, 'opener', {
            get: () => window, // Pretend we opened ourselves
            configurable: true
        });
    }
} catch { }

// 5. Ensure OAuth popups open in the same tab (prevents them getting blocked by the WindowOpenHandler)
try {
    window.open = function (url) {
        if (url && (url.includes('accounts.google.com') || url.includes('accounts.youtube.com'))) {
            window.location.href = url;
            return window; // Return window to prevent popup blocker
        }
        // Let the main process handle normal popups
        return window.open(url);
    };
} catch { }