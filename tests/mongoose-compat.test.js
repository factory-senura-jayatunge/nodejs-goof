'use strict';

var assert = require('node:assert/strict');
var childProcess = require('node:child_process');
var test = require('node:test');
var mongoose = require('mongoose');
var BSON = require('mongodb').BSON;

test('preserves the todo and login schema types and query casting', function () {
  var Todo = mongoose.model('CompatibilityTodo', new mongoose.Schema({
    content: Buffer,
    updated_at: Date
  }));
  var User = mongoose.model('CompatibilityUser', new mongoose.Schema({
    username: String,
    password: String
  }));
  var todo = new Todo({ content: 'buy milk', updated_at: 1700000000000 });
  assert.equal(todo.validateSync(), undefined);
  assert.ok(Buffer.isBuffer(todo.content));
  assert.equal(todo.content.toString(), 'buy milk');
  assert.equal(todo.updated_at.getTime(), 1700000000000);
  var query = User.find({ username: 'test@example.com', password: 'test-password' });
  assert.deepEqual(query.cast(User), {
    username: 'test@example.com',
    password: 'test-password'
  });
  var byId = Todo.findById(String(todo._id));
  assert.ok(byId.cast(Todo)._id.equals(todo._id));
  assert.deepEqual(Todo.find({}).cast(Todo), {});
});

test('sanitizeProjection strips expressions and preserves supported operators', function () {
  var Model = mongoose.model('CompatibilityProjection', new mongoose.Schema({
    name: String,
    password: { type: String, select: false },
    scores: [Number]
  }));
  var query = Model.find().select({
    name: { $concat: ['$password'] },
    scores: { $slice: ['$password', 1] },
    alias: '$password',
    score: { $meta: 'textScore' },
    window: { $slice: [0, 2] }
  }).setOptions({ sanitizeProjection: true });
  assert.deepEqual(query.projection(), {
    name: 1,
    scores: 1,
    alias: 1,
    score: { $meta: 'textScore' },
    window: { $slice: [0, 2] }
  });
});

test('sanitizeFilter sanitizes selectors inside $nor', function () {
  var filter = { $nor: [{ password: { $ne: null } }] };
  mongoose.sanitizeFilter(filter);
  assert.deepEqual(filter, { $nor: [{ password: { $eq: { $ne: null } } }] });
});

test('sanitizeFilter rejects untrusted internal top-level operators', function () {
  var injected = {
    $_internalSchemaXor: [{ password: { $ne: null } }, { $alwaysFalse: 1 }]
  };
  assert.throws(function () { mongoose.sanitizeFilter(injected); }, /not allowed/);
  assert.throws(function () {
    mongoose.sanitizeFilter({ $nor: [injected] });
  }, /not allowed/);
});

test('rejects forged BSON values while accepting real ObjectIds', function () {
  var Model = mongoose.model('CompatibilityBson', new mongoose.Schema({
    password: String
  }));
  var forgedId = { _bsontype: 'ObjectID', id: '' };
  var forgedRegex = { _bsontype: 'BSONRegExp', pattern: '^test', options: '' };
  assert.throws(function () { Model.findById(forgedId).cast(Model); }, /Cast to ObjectId failed/);
  // Mongoose 9 leaves the forged object in the filter; the driver's BSON
  // serializer refuses _bsontype values it did not create, so it never reaches the server.
  var castFilter = Model.findOne({ password: forgedRegex }).cast(Model);
  assert.throws(function () { BSON.serialize(castFilter); }, { name: 'BSONVersionError' });
  assert.equal(mongoose.isObjectIdOrHexString(forgedId), false);
  var realId = new mongoose.Types.ObjectId();
  assert.ok(Model.findById(realId).cast(Model)._id.equals(realId));
});

function isolatedCheck(source) {
  var result = childProcess.spawnSync(process.execPath, ['-e',
    "var assert = require('node:assert/strict');" +
    'var mongoose = require(' + JSON.stringify(require.resolve('mongoose')) + ');' +
    source
  ], { encoding: 'utf8', timeout: 10000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('does not walk inherited functions when setting dotted paths', function () {
  isolatedCheck(
    "var Model = mongoose.model('Dotted', new mongoose.Schema({ meta: {} }));" +
    'var original = Object.prototype.toString.call;' +
    'new Model(JSON.parse(\'{"meta.toString.call":1}\'));' +
    'assert.equal(Object.prototype.toString.call, original);'
  );
});

test('does not walk inherited functions when hydrating stored documents', function () {
  isolatedCheck(
    "var Model = mongoose.model('Hydrated', new mongoose.Schema({ name: String }, { strict: false }));" +
    'var original = Object.prototype.toString.call;' +
    'Model.hydrate(JSON.parse(\'{"name":"test","toString":{"call":1}}\'));' +
    'assert.equal(Object.prototype.toString.call, original);'
  );
});

test('does not walk inherited functions when merging replacement updates', function () {
  isolatedCheck(
    "var Model = mongoose.model('Replaced', new mongoose.Schema({ name: String }));" +
    'var original = Object.prototype.toString.call;' +
    'Model.findOneAndReplace({}, JSON.parse(\'{"toString":{"call":1}}\'));' +
    'assert.equal(Object.prototype.toString.call, original);'
  );
});

test('rejects prototype-polluting schema paths', function () {
  isolatedCheck(
    'var schema = new mongoose.Schema();' +
    'var original = Object.prototype.toString;' +
    "assert.throws(function () { schema.path('__proto__.toString', [String]); });" +
    'assert.equal(Object.prototype.toString, original);'
  );
});
