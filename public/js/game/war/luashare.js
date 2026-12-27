// Galactic War fork (GPL-3.0-or-later): a script loaded many times in one Lua machine shares its code (js/lua.js load).
//
// Every AI plan has an environment of its own, and loads the same libraries into it. Reading a compiled script makes an object
// for each of its instructions, so a battle's start made over a gigabyte of them, nearly all copies. Instructions, constants and
// debugging data never change once they are read: here a load gets functions of its own (they keep the last closure made of them,
// and a save's label), and shares those lists with the loads before it. Ids are handed out in the same order as by a real load.

/** `proto`, a loaded script's outermost function, copied into `into`; `L` is the Lua thread that loads it. */
function share(L, proto, into) {
  const { code, k, lineinfo, upvalues, locvars, numparams, is_vararg, maxstacksize, linedefined, lastlinedefined, source } = proto;
  Object.assign(into, { code, k, lineinfo, upvalues, locvars, numparams, is_vararg, maxstacksize, linedefined, lastlinedefined, source });
  into.p = [];
  for (const inner of proto.p) into.p.push(share(L, inner, new proto.constructor(L)));
  return into;
}

/** An empty script, compiled: a load of it makes the closure that the shared code goes into. */
let empty = null;
function emptyChunk(lua, aux, str) {
  if (empty) return empty;
  const L = aux.luaL_newstate(),
    bytes = [];
  aux.luaL_loadbuffer(L, str(''), null, str('@'));
  lua.lua_dump(L, (_, b, size) => (bytes.push(...b.slice(0, size)), 0), null, false);
  lua.lua_close(L);
  return (empty = Uint8Array.from(bytes));
}

/**
 * Pushes the function of a compiled script, as luaL_loadbuffer does, and returns what that returns. `made` is the machine's record
 * of the script ({ chunk }), which keeps the first function read from it.
 */
export function loadShared({ lua, aux, str }, L, made, name) {
  const top = () => L.stack[L.top - 1].value;
  if (!made.proto) {
    const status = aux.luaL_loadbuffer(L, made.chunk, made.chunk.length, str('@' + name));
    if (status === lua.LUA_OK) made.proto = top().p;
    return status;
  }
  const status = aux.luaL_loadbuffer(L, emptyChunk(lua, aux, str), empty.length, str('@' + name));
  if (status === lua.LUA_OK) share(L, made.proto, top().p);
  return status;
}
