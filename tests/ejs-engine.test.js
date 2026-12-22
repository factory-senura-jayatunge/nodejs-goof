'use strict';

var assert = require('node:assert/strict');
var path = require('node:path');
var test = require('node:test');
var express = require('express');
var marked = require('marked').marked;
var ejsEngine = require('../ejs-engine');

var views = path.join(__dirname, '..', 'views');

function render(view, locals) {
  var options = {
    cache: false,
    settings: {
      views: views,
      'view engine': 'ejs'
    }
  };

  Object.keys(locals || {}).forEach(function (key) {
    options[key] = locals[key];
  });

  return new Promise(function (resolve, reject) {
    ejsEngine(path.join(views, view), options, function (err, html) {
      if (err) {
        return reject(err);
      }
      resolve(html);
    });
  });
}

test('wraps each EJS view that uses layout() in the layout template', async function () {
  var pages = [
    ['index.ejs', {
      title: 'Patch TODO List',
      marked: marked,
      todos: [{ _id: 'abc123', content: 'buy **milk**' }]
    }],
    ['admin.ejs', {
      title: 'Admin Access',
      granted: false,
      redirectPage: '/admin'
    }],
    ['edit.ejs', {
      title: 'TODO',
      current: 'abc123',
      todos: [{ _id: 'abc123', content: 'buy milk' }]
    }]
  ];

  for (var i = 0; i < pages.length; i += 1) {
    var html = await render(pages[i][0], pages[i][1]);
    assert.ok(html.indexOf('<!DOCTYPE html>') !== -1);
    assert.ok(html.indexOf('<div id="layout">') !== -1);
    assert.equal((html.match(/<div id="layout">/g) || []).length, 1);
    assert.ok(html.indexOf('layout(') === -1);
  }
});

test('preserves escaped EJS output', async function () {
  var html = await render('edit.ejs', {
    title: '<script>x</script>',
    current: '1',
    todos: [{ _id: '1', content: '\"><img src=x onerror=alert(1)>' }]
  });

  assert.ok(html.indexOf('<title>&lt;script&gt;x&lt;/script&gt;</title>') !== -1);
  assert.ok(html.indexOf('value=\"&#34;&gt;&lt;img src=x onerror=alert(1)&gt;\"') !== -1);
});

test('renders through Express using the configured EJS engine', async function () {
  var app = express();
  app.engine('ejs', ejsEngine);
  app.set('views', views);
  app.set('view engine', 'ejs');

  var html = await new Promise(function (resolve, reject) {
    app.render('admin', {
      title: 'Admin Access',
      granted: false,
      redirectPage: '/admin'
    }, function (err, output) {
      if (err) {
        return reject(err);
      }
      resolve(output);
    });
  });

  assert.ok(html.indexOf('<title>Admin Access</title>') !== -1);
  assert.ok(html.indexOf('<div id=\"layout\">') !== -1);
  assert.ok(html.indexOf('value=\"/admin\"') !== -1);
});

test('does not treat view locals as EJS compiler options', async function () {
  var marker = '__ejsEngineCompileOptionInjected';
  var maliciousName = 'x; global.' + marker + ' = true; var s';
  global[marker] = false;

  try {
    var html = await render('index.ejs', {
      title: 'Safe',
      marked: marked,
      todos: [],
      client: true,
      outputFunctionName: maliciousName,
      settings: {
        views: views,
        'view engine': 'ejs',
        'view options': {
          client: true,
          outputFunctionName: maliciousName
        }
      }
    });

    assert.ok(html.indexOf('<title>Safe</title>') !== -1);
    assert.equal(global[marker], false);
  } finally {
    delete global[marker];
  }
});
