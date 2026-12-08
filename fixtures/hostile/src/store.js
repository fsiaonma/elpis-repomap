// Notes are kept in memory.
const notes = new Map();
let nextId = 1;

function list() {
  return [...notes.values()];
}

function add(text) {
  const note = { id: nextId, text };
  notes.set(nextId, note);
  nextId += 1;
  return note;
}

function remove(id) {
  return notes.delete(id);
}

module.exports = { list, add, remove };
