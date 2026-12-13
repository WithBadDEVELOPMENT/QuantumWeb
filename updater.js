const fs = require('fs');
const path = require('path');

const OWNER = 'WithBadDEVELOPMENT';
const REPO = 'QuantumWeb';
const PKG_PATH = path.join(__dirname, 'package.json');

function getCurrentVersion() {
    const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
    return String(pkg.version || '0.0.0').replace(/^v/i, '');
}

function normalizeVersion(v) {
    return String(v || '0.0.0').replace(/^v/i, '').trim();
}

function isNewerVersion(latest, current) {
    const a = normalizeVersion(latest).split('.').map(Number);
    const b = normalizeVersion(current).split('.').map(Number);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
        const diff = (a[i] || 0) - (b[i] || 0);
        if (diff > 0) return true;
        if (diff < 0) return false;
    }
    return false;
}

async function checkForUpdate() {
    const currentVersion = getCurrentVersion();
    const apiUrl = `https://api.github.com/repos/${OWNER}/${REPO}/releases/latest`;

    const res = await fetch(apiUrl, {
        headers: {
            'User-Agent': `${OWNER}-${REPO}-updater`,
            'Accept': 'application/vnd.github+json'
        }
    });

    if (!res.ok) {
        throw new Error(`GitHub releases API returned ${res.status}`);
    }

    const release = await res.json();
    const latestVersion = normalizeVersion(release.tag_name);
    const updateAvailable = isNewerVersion(latestVersion, currentVersion);

    return {
        updateAvailable,
        currentVersion,
        latestVersion,
        releaseName: release.name || release.tag_name,
        releaseUrl: release.html_url,
        publishedAt: release.published_at,
        notes: release.body || '',
        zipUrl: release.zipball_url
    };
}

module.exports = {
    getCurrentVersion,
    checkForUpdate
};
