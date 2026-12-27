import assert from 'node:assert/strict';
import test from 'node:test';
import { fsCloneEntry, fsLocateFile, fsReplayTransfer, fsRevision, fsTransfer, fsWriteContent } from '../src/core/state.js';

function fixture() {
  const file = { type: 'file', name: 'notes.txt', content: 'source' };
  const existing = { type: 'file', name: file.name, content: 'destination', mtime: 1 };
  const archive = { type: 'folder', name: 'Archive', children: [existing] };
  const documents = [{ type: 'folder', name: 'Project', children: [file, archive] }];
  const fs = { Documents: { children: documents } };
  return { fs, file, existing, archive, project: documents[0] };
}

test('move with Keep both can be undone and redone without changing the original destination file', () => {
  const { fs, file, existing, archive, project } = fixture();
  const fromDir = 'Documents/Project';
  const records = fsTransfer(fs, [{ f: file, dir: fromDir }], fromDir + '/Archive', { copy: false });
  assert.equal(file.name, 'notes - Copy.txt');
  assert.deepEqual(archive.children, [existing, file]);
  const undone = fsReplayTransfer(fs, records, true);
  assert.equal(file.name, 'notes.txt');
  assert.ok(project.children.includes(file));
  assert.deepEqual(archive.children, [existing]);
  fsReplayTransfer(fs, undone, false);
  assert.deepEqual(archive.children, [existing, file]);
  assert.ok(!project.children.includes(file));
});

test('move into a descendant leaves the source folder intact', () => {
  const { fs, project, archive } = fixture();
  const entries = [{ f: project, dir: 'Documents' }];
  for (const copy of [false, true]) {
    assert.deepEqual(fsTransfer(fs, entries, 'Documents/Project/Archive', { copy }), []);
    assert.deepEqual(fs.Documents.children, [project]);
    assert.ok(project.children.includes(archive));
  }
});

test('Replace confirms the same version and Undo restores the replaced file', () => {
  const { fs, file, existing, archive } = fixture();
  const fromDir = 'Documents/Project';
  const destination = fromDir + '/Archive';
  const entries = [{ f: file, dir: fromDir }];
  const conflicts = new Map([[file.name, { file: existing, mtime: 1 }]]);
  const options = { copy: true, mode: 'replace', conflicts };
  const records = fsTransfer(fs, entries, destination, options);
  assert.deepEqual(archive.children.map(f => f.content), ['source']);
  assert.notEqual(archive.children[0], file);
  const undone = fsReplayTransfer(fs, records, true);
  assert.deepEqual(archive.children, [existing]);

  existing.mtime = 2;
  existing.content = 'edited while the dialog was open';
  assert.deepEqual(fsReplayTransfer(fs, undone, false), []);
  fsTransfer(fs, entries, destination, options);
  assert.deepEqual(archive.children.map(f => f.name), ['notes.txt', 'notes - Copy.txt']);
  assert.equal(archive.children[0].content, 'edited while the dialog was open');
});

test('an open document follows its folder and never binds to a new file at its old path', () => {
  const { fs, file, project } = fixture();
  file.documentId = 'original';
  const ref = { dir: 'Documents/Project', name: 'notes.txt', id: file.documentId };
  const copy = fsCloneEntry(project);
  assert.equal(copy.children[0].documentId, undefined);

  project.name = 'Moved';
  file.name = 'renamed.txt';
  fs.Documents.children.push(copy);
  assert.deepEqual(fsLocateFile(fs, ref), { dir: 'Documents/Moved', file });

  fs.Trash = { children: [project] };
  fs.Documents.children.shift();
  assert.equal(fsLocateFile(fs, ref), null);
  fs.Documents.children.push(fs.Trash.children.pop());
  assert.equal(fsLocateFile(JSON.parse(JSON.stringify(fs)), ref).file.documentId, 'original');
});

test('a save advances the content revision even when the clock has not changed', () => {
  const { file } = fixture();
  assert.equal(fsRevision(file), 0);
  fsWriteContent(file, 'first edit', 7);
  const firstRevision = fsRevision(file);
  fsWriteContent(file, 'second edit', 7);
  assert.equal(fsRevision(file), firstRevision + 1);
  fsWriteContent(file, 'second edit', 8);
  file.name = 'renamed.txt';
  assert.equal(fsRevision(file), firstRevision + 1);
  assert.equal(fsRevision(fsCloneEntry(file)), 0);
});
