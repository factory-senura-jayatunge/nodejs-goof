'use strict';

var ejs = require('ejs');
var path = require('path');

function copyLocals(source) {
  var locals = Object.create(null);

  Object.keys(source || {}).forEach(function (key) {
    locals[key] = source[key];
  });

  return locals;
}

function ejsEngine(filePath, options, callback) {
  function render(viewPath, viewOptions) {
    var layoutName;
    var locals = copyLocals(viewOptions);

    locals.layout = function (name) {
      layoutName = name;
    };

    ejs.renderFile(viewPath, locals, {
      cache: Boolean(options.cache),
      delimiter: '%',
      openDelimiter: '<',
      closeDelimiter: '>'
    }, function (err, html) {
      if (err || !layoutName) {
        return callback(err, html);
      }

      var layoutPath = path.resolve(path.dirname(viewPath), layoutName);
      if (path.extname(layoutPath) !== '.ejs') {
        layoutPath += '.ejs';
      }

      var layoutLocals = copyLocals(viewOptions);
      layoutLocals.body = html;
      render(layoutPath, layoutLocals);
    });
  }

  render(filePath, options);
}

module.exports = ejsEngine;
