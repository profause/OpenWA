import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPlaceholders } from './templatePlaceholders.ts';

const keys = (template: Parameters<typeof extractPlaceholders>[0]) =>
  extractPlaceholders(template).map(({ key }) => key);

test('a text template reads its header, body and footer', () => {
  assert.deepEqual(keys({ header: 'Hi {{name}}', body: 'Order {order}', footer: 'Bye' }), ['name', 'order']);
});

test('a list template reads the button label, every section title and every row field', () => {
  const template = {
    body: 'Pick {{product}}',
    buttonText: 'Show {{count}} options',
    sections: [
      { title: 'For {{name}}', rows: [{ title: '{{size}}', description: 'Ships in {{days}}' }] },
      { title: 'Other', rows: [{ title: 'Plain' }] },
    ],
  };

  assert.deepEqual(keys(template), ['count', 'days', 'name', 'product', 'size']);
});

test('a buttons template reads every button label', () => {
  assert.deepEqual(keys({ body: 'Confirm {order}', buttons: [{ body: 'Yes' }, { body: 'Ask {{agent}}' }] }), [
    'agent',
    'order',
  ]);
});

test('a variable written both ways keeps the form it is first written in, once', () => {
  const template = { body: '{{name}} and {{name}}', sections: [{ rows: [{ title: '{name}' }] }] };

  assert.deepEqual(extractPlaceholders(template), [{ key: 'name', token: '{{name}}' }]);
});

test('missing interactive fields read as no variables', () => {
  assert.deepEqual(keys({}), []);
  assert.deepEqual(keys({ body: null, sections: null, buttons: null }), []);
  assert.deepEqual(keys({ sections: [], buttons: [] }), []);
  assert.deepEqual(keys({ sections: [{ rows: [] }] }), []);
});
