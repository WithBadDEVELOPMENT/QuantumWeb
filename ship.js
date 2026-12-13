const { execSync } = require('child_process');
const pkg = require('./package.json');

const tag = `v${pkg.version}`;
const msg = process.argv.slice(2).join(' ') || `Release ${tag}`;

function run(cmd) {
    console.log(`> ${cmd}`);
    execSync(cmd, { stdio: 'inherit' });
}

run('git add -A');
try {
    run(`git commit -m "${msg.replace(/"/g, '\\"')}"`);
} catch {
    console.log('Nothing new to commit, continuing...');
}

try {
    run(`git tag ${tag}`);
} catch {
    console.log(`Tag ${tag} already exists locally, continuing...`);
}

run('git push');
run('git push --tags');
console.log(`Pushed branch and tag ${tag} to GitHub.`);
