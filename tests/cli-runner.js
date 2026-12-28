/**
 * CLI Test Runner for MicroMonsta 2 Test Suite
 * Executes scripts in the exact same global order as index.html / tests/index.html
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.resolve(__dirname, '..');
global.PKG_JSON = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
global.INDEX_HTML = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
global.STYLE_CSS = fs.readFileSync(path.join(rootDir, 'css/style.css'), 'utf8');
global.DOCS_CSS = fs.readFileSync(path.join(rootDir, 'css/docs.css'), 'utf8');
global.DOCS_PAGES = {
    'guide.html': fs.readFileSync(path.join(rootDir, 'guide.html'), 'utf8'),
    'compare.html': fs.readFileSync(path.join(rootDir, 'compare.html'), 'utf8'),
    'faq.html': fs.readFileSync(path.join(rootDir, 'faq.html'), 'utf8')
};
const scriptFiles = [
    'js/version.js',
    'js/mm2-specs.js',
    'js/sysex-parser.js',
    'js/patch-librarian.js',
    'js/wavetable-engine.js',
    'js/tab-sync.js',
    'js/midi-manager.js',
    'js/ui-controls.js',
    'js/ui-keyboard.js',
    'js/memory-manager.js',
    'js/history-manager.js',
    'js/librarian-ui.js',
    'js/wavetable-ui.js',
    'js/editor-panels.js',
    'js/app.js',
    'tests/test-helpers.js',
    'tests/domains/sysex-and-specs.test.js',
    'tests/domains/librarian.test.js',
    'tests/domains/midi-and-sync.test.js',
    'tests/domains/undo-and-compare.test.js',
    'tests/domains/editor-ui-controls.test.js',
    'tests/domains/drag-drop-and-mod.test.js',
    'tests/domains/tab-sync.test.js',
    'tests/domains/wavetable.test.js',
    'tests/test-suite.js'
];

/**
 * Parse CLI flags for domain filtering, listing, and help output.
 */
function parseCliArgs(argv) {
    const domains = [];
    let listOnly = false;
    let showHelp = false;

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--list') {
            listOnly = true;
        } else if (arg === '--help' || arg === '-h') {
            showHelp = true;
        } else if (arg === '--domain' || arg === '-d') {
            const next = argv[i + 1];
            if (!next || next.startsWith('-')) {
                throw new Error(`Missing value after ${arg}`);
            }
            domains.push(...next.split(',').filter(Boolean));
            i++;
        } else if (arg.startsWith('--domain=')) {
            const val = arg.slice('--domain='.length);
            if (!val) throw new Error('Missing value after --domain=');
            domains.push(...val.split(',').filter(Boolean));
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }

    return { domains, listOnly, showHelp };
}

let cliOptions;
try {
    cliOptions = parseCliArgs(process.argv.slice(2));
} catch (err) {
    console.error(`${err.message}\nUsage: node tests/cli-runner.js [--domain <name>] [--list]`);
    process.exit(1);
}

if (cliOptions.showHelp) {
    console.log('Usage: node tests/cli-runner.js [--domain <name>] [--list]');
    console.log('  --domain, -d <name>  Run matching test domain(s); repeatable or comma-separated.');
    console.log('  --list               List registered test domain slugs and names.');
    process.exit(0);
}

for (const relPath of scriptFiles) {
    const isDomainFile = relPath.startsWith('tests/domains/') && relPath.endsWith('.test.js');
    if (typeof MM2TestRunner !== 'undefined') {
        MM2TestRunner._currentDomainSlug = isDomainFile ? path.basename(relPath, '.test.js') : null;
    }
    const fullPath = path.join(rootDir, relPath);
    const code = fs.readFileSync(fullPath, 'utf8');
    vm.runInThisContext(code, { filename: fullPath });
}
if (typeof MM2TestRunner !== 'undefined') {
    MM2TestRunner._currentDomainSlug = null;
}

if (cliOptions.listOnly) {
    for (const suite of MM2TestRunner._suites) {
        console.log(`${suite.slug || '-'} : ${suite.domainName}`);
    }
    process.exit(0);
}

runAllTests(console.log, { domains: cliOptions.domains }).then(({ passed, failed }) => {
    if (failed > 0) {
        console.error(`Tests failed with ${failed} errors.`);
        process.exit(1);
    } else {
        console.log(`All ${passed} tests passed successfully!`);
        process.exit(0);
    }
}).catch(err => {
    console.error('Fatal test error:', err);
    process.exit(1);
});
