import { getMonacoLanguage, getLanguageDisplayName } from './src/utils/languageHelper.js';

const cases = [
  { file: 'App.js', expected: 'javascript' },
  { file: 'Component.jsx', expected: 'javascript' },
  { file: 'index.ts', expected: 'typescript' },
  { file: 'types.tsx', expected: 'typescript' },
  { file: 'index.html', expected: 'html' },
  { file: 'about.htm', expected: 'html' },
  { file: 'styles.css', expected: 'css' },
  { file: 'package.json', expected: 'json' },
  { file: 'Main.java', expected: 'java' },
  { file: 'README.md', expected: 'markdown' },
  { file: 'script.py', expected: 'python' },
  { file: 'data.xyz_unknown', expected: 'plaintext' },
  { file: 'noextension', expected: 'plaintext' },
  { file: '', expected: 'plaintext' },
  { file: null, expected: 'plaintext' },
];

console.log('Testing Language Helper Mappings:');
let passed = 0;
for (const tc of cases) {
  const result = getMonacoLanguage(tc.file);
  if (result === tc.expected) {
    console.log(`  [PASS] "${tc.file}" -> ${result} (${getLanguageDisplayName(result)})`);
    passed++;
  } else {
    console.error(`  [FAIL] "${tc.file}": expected ${tc.expected}, got ${result}`);
  }
}

if (passed === cases.length) {
  console.log(`\nAll ${passed}/${cases.length} language detection tests passed!`);
} else {
  process.exit(1);
}
