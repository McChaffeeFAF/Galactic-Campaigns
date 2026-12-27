// Galactic War fork (GPL-3.0-or-later): one command to the playtest's table (table.mjs), and its answer.
//   node tools/war-playtest/say.mjs <port> <seat> <command...>
const [port, seat, ...words] = process.argv.slice(2);
try {
  const r = await fetch(`http://127.0.0.1:${port}/${seat}`, { method: 'POST', body: words.join(' ') });
  process.stdout.write(await r.text());
} catch {
  console.log('The table does not answer. The playtest may be over.');
}
