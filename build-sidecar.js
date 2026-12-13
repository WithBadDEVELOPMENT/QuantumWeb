const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rustInfo = execSync('rustc -vV', { encoding: 'utf8' });
const match = rustInfo.match(/host:\s*(\S+)/);
if (!match) {
    console.error('Could not detect Rust target triple.');
    process.exit(1);
}

const targetTriple = match[1];
const binDir = path.join(__dirname, 'src-tauri', 'binaries');
fs.mkdirSync(binDir, { recursive: true });

execSync('.\\node_modules\\.bin\\pkg.cmd server.js --targets node22-win-x64 --output temp-server.exe', {
    stdio: 'inherit'
});

fs.renameSync('temp-server.exe', path.join(binDir, `quantum-server-${targetTriple}.exe`));
console.log(`Done: src-tauri/binaries/quantum-server-${targetTriple}.exe`);
