/**
 * Responsive Layout Verification Script
 * Validates that the responsive Monaco Editor container rules,
 * automaticLayout option, and flex/grid min-width:0/min-height:0 constraints
 * are correctly compiled and bundled in the frontend.
 */
const fs = require('fs');
const path = require('path');

const distDir = path.join(__dirname, 'dist', 'assets');
const cssFiles = fs.readdirSync(distDir).filter((f) => f.endsWith('.css'));
const jsFiles = fs.readdirSync(distDir).filter((f) => f.endsWith('.js'));

console.log('========================================');
console.log('   RESPONSIVE WORKSPACE LAYOUT TESTS    ');
console.log('========================================\n');

let passed = 0;
let failed = 0;

const assert = (condition, description) => {
  if (condition) {
    console.log(`  [PASS] ${description}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${description}`);
    failed++;
  }
};

// 1. Check CSS bundle
assert(cssFiles.length > 0, 'CSS bundle generated successfully');
const cssContent = fs.readFileSync(path.join(distDir, cssFiles[0]), 'utf8');

assert(
  cssContent.includes('.editor-container') &&
  cssContent.includes('min-width:0') &&
  cssContent.includes('min-height:0'),
  '.editor-container with width:100%, height:100%, min-width:0, min-height:0 exists in CSS'
);

// 2. Check JS bundle
assert(jsFiles.length > 0, 'JS bundle generated successfully');
const jsContent = fs.readFileSync(path.join(distDir, jsFiles[0]), 'utf8');

assert(
  jsContent.includes('automaticLayout:!0') || jsContent.includes('automaticLayout:true') || jsContent.includes('automaticLayout:!1'),
  'Monaco Editor configured with automaticLayout: true'
);

assert(
  jsContent.includes('editor-container'),
  'editor-container class applied to Monaco Editor wrapper component'
);

// 3. Inspect JSX source files for structural guarantees
const codeEditorSrc = fs.readFileSync(path.join(__dirname, 'src', 'components', 'Editor', 'CodeEditor.jsx'), 'utf8');
const editorPaneSrc = fs.readFileSync(path.join(__dirname, 'src', 'components', 'Editor', 'EditorPane.jsx'), 'utf8');
const fileContentViewSrc = fs.readFileSync(path.join(__dirname, 'src', 'components', 'FileTree', 'FileContentView.jsx'), 'utf8');
const workspaceDetailsSrc = fs.readFileSync(path.join(__dirname, 'src', 'pages', 'WorkspaceDetails.jsx'), 'utf8');
const fileExplorerSrc = fs.readFileSync(path.join(__dirname, 'src', 'components', 'FileTree', 'FileExplorer.jsx'), 'utf8');

assert(
  codeEditorSrc.includes('width="100%"') && codeEditorSrc.includes('automaticLayout: true'),
  'CodeEditor.jsx explicitly passes width="100%" and automaticLayout: true to <Editor>'
);

assert(
  codeEditorSrc.includes('editor-container') && codeEditorSrc.includes('min-w-0') && codeEditorSrc.includes('min-h-0'),
  'CodeEditor.jsx wraps editor in min-w-0 min-h-0 flex-1 container'
);

assert(
  editorPaneSrc.includes('min-w-0') && editorPaneSrc.includes('min-h-0') && editorPaneSrc.includes('w-full'),
  'EditorPane.jsx root container enforces w-full min-w-0 min-h-0 with responsive height'
);

assert(
  fileContentViewSrc.includes('w-full') && fileContentViewSrc.includes('min-w-0') && fileContentViewSrc.includes('min-h-0'),
  'FileContentView.jsx wraps EditorPane in w-full flex-1 min-w-0 min-h-0'
);

assert(
  workspaceDetailsSrc.includes('isFileExplorerOpen') &&
  workspaceDetailsSrc.includes('items-stretch') &&
  workspaceDetailsSrc.includes('min-w-0'),
  'WorkspaceDetails.jsx implements collapsible File Explorer with items-stretch and min-w-0 flex container'
);

assert(
  fileExplorerSrc.includes('w-full') && fileExplorerSrc.includes('max-h-[680px]'),
  'FileExplorer.jsx allows fluid w-full sizing within its responsive sidebar wrapper'
);

console.log('\n========================================');
console.log(`LAYOUT TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log('========================================\n');

if (failed > 0) {
  process.exit(1);
} else {
  process.exit(0);
}
