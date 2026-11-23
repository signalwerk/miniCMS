import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCollectionOperation, isSingletonCollection, validateCollectionCardinality } from './singleton.js';
import { validateSourceConfig } from './content.js';

const singleton = { name: 'header', singleton: true };
test('singletons permit an empty draft and one record, and forbid extra records and destructive document actions', () => {
  assert(isSingletonCollection(singleton));
  assert(!isSingletonCollection({ singleton: 'true' }));
  for (const count of [0, 1]) validateCollectionCardinality(singleton, count);
  assertCollectionOperation(singleton, 'create', 0);
  assertCollectionOperation(singleton, 'save', 1);
  for (const operation of ['delete', 'rename']) assert.throws(() => assertCollectionOperation(singleton, operation), { status: 409 });
  assert.throws(() => assertCollectionOperation(singleton, 'create', 1), { status: 409 });
  assert.throws(() => validateCollectionCardinality(singleton, 2), { status: 409 });
  for (const operation of ['create', 'delete', 'rename']) assertCollectionOperation({}, operation, 10);
});

test('singleton schema rejects ambiguous types, filename patterns and hierarchy', () => {
  const config = () => ({ connectors: {default: {name:'github',repo:'example/project',base_url:'https://auth.example.com',branch:'main'}}, site:{}, node_types:{ header:{fields:{}}, other:{fields:{}} },collections:{ header:{singleton:true,folder:'content/header',node_type:'header'} } });
  validateSourceConfig(config());
  for (const change of [{singleton:'true'},{slug:'{{title}}'},{hierarchy:{enabled:true}},{allowed_types:['header','other']}]) {
    const value=config();Object.assign(value.collections.header,change);
    assert.throws(()=>validateSourceConfig(value), /singleton|Singleton/);
  }
});
