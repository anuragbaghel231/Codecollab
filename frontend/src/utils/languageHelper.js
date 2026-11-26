/**
 * Language Helper Utility for Monaco Editor
 * Maps file extensions to Monaco Editor supported languages.
 */

const EXTENSION_MAP = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'css',
  less: 'css',
  json: 'json',
  java: 'java',
  md: 'markdown',
  markdown: 'markdown',
  py: 'python',
  pyw: 'python',
  cpp: 'cpp',
  c: 'c',
  h: 'c',
  hpp: 'cpp',
  cs: 'csharp',
  go: 'go',
  rs: 'rust',
  php: 'php',
  rb: 'ruby',
  sql: 'sql',
  sh: 'shell',
  bash: 'shell',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  txt: 'plaintext',
};

const DISPLAY_NAMES = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  html: 'HTML',
  css: 'CSS',
  json: 'JSON',
  java: 'Java',
  markdown: 'Markdown',
  python: 'Python',
  plaintext: 'Plain Text',
};

/**
 * Detects Monaco language mode from a file name based on its extension.
 * @param {string} fileName - File name with extension (e.g., 'App.jsx', 'README.md')
 * @returns {string} Monaco language identifier (e.g., 'javascript', 'markdown', 'plaintext')
 */
export const getMonacoLanguage = (fileName) => {
  if (!fileName || typeof fileName !== 'string') {
    return 'plaintext';
  }

  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex === -1 || dotIndex === fileName.length - 1) {
    return 'plaintext';
  }

  const extension = fileName.slice(dotIndex + 1).toLowerCase();
  return EXTENSION_MAP[extension] || 'plaintext';
};

/**
 * Returns a human-friendly display label for a Monaco language.
 * @param {string} language - Monaco language identifier
 * @returns {string} Human-friendly label (e.g., 'JavaScript', 'Plain Text')
 */
export const getLanguageDisplayName = (language) => {
  if (!language) return 'Plain Text';
  return DISPLAY_NAMES[language] || language.toUpperCase();
};

export default {
  getMonacoLanguage,
  getLanguageDisplayName,
};
