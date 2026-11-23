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

try {
    if (!window.chrome) {
        Object.defineProperty(window, 'chrome', { value: { runtime: {} }, configurable: true });
    }
} catch { }

try {
    if (navigator.webdriver) {
        Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
    }
} catch { }