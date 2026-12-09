// Source-file categories, shared by the extractor and the independent extraction.
// Paths are relative to vendor/creator-docs, with forward slashes.
'use strict';
const ENGINE = 'content/en-us/reference/engine/';
const CATEGORIES = [
  { key: 'cloud.specs', test: f => f.startsWith('content/en-us/reference/cloud/') && f.endsWith('.json') },
  { key: 'engine.classes', test: f => f.startsWith(ENGINE + 'classes/') && f.endsWith('.yaml') },
  { key: 'engine.datatypes', test: f => f.startsWith(ENGINE + 'datatypes/') && f.endsWith('.yaml') },
  { key: 'engine.enums', test: f => f.startsWith(ENGINE + 'enums/') && f.endsWith('.yaml') },
  { key: 'engine.globals', test: f => f.startsWith(ENGINE + 'globals/') && f.endsWith('.yaml') },
  { key: 'engine.libraries', test: f => f.startsWith(ENGINE + 'libraries/') && f.endsWith('.yaml') },
  { key: 'nav.files', test: f => f.startsWith('content/common/navigation/') && /\.ya?ml$/.test(f) },
  { key: 'pages.md', test: f => f.startsWith('content/en-us/') && f.endsWith('.md') },
];
module.exports = { CATEGORIES };
