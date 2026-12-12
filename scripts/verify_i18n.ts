import assert from 'node:assert/strict';
import { locale, setLocalePref, t, type MessageKey } from '../src/i18n';
import ja from '../src/i18n/ja';
import zh from '../src/i18n/zh';

function flatten(messages: typeof ja) {
  return Object.fromEntries(Object.entries(messages).flatMap(([group, entries]) =>
    Object.entries(entries).map(([key, value]) => [group + '.' + key, value])
  ));
}

const japanese = flatten(ja);
const chinese = flatten(zh);
assert.deepEqual(Object.keys(japanese).sort(), Object.keys(chinese).sort());

const parameters = (message: string) => [...message.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
for (const key of Object.keys(japanese)) {
  assert.deepEqual(parameters(japanese[key]), parameters(chinese[key]), key);
}

for (const lang of ['zh', 'ja'] as const) {
  setLocalePref(lang);
  assert.equal(locale.value, lang);
  for (const [key, message] of Object.entries(lang === 'ja' ? japanese : chinese)) {
    const params = Object.fromEntries(parameters(message).map(name => [name, '[' + name + ']']));
    assert.equal(t(key as MessageKey, params), message.replace(/\{(\w+)\}/g, '[$1]'), key);
  }
}
console.log(Object.keys(japanese).length, 'messages verified in both locales');
