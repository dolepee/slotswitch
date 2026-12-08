import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { recoveryBackup, canConsiderBackup } from "../src/recoveryBackup.ts";

const { roster, preferences, snapshot } = JSON.parse(readFileSync(new URL("../public/hosted-recovery-v5-proof.json", import.meta.url))).replay;
const at = snapshot.time;
const row = id => roster.find(slot => slot.id === id);
const cycle = [1,7,2,8];
const source = { clinic: 4, id: 1, state: "open", expiry: at + 100, moves: cycle.map((id,i) => ({
  holder: row(id).holder, gives: row(id), receives: row(cycle[(i+1)%4]), approved: i !== 3,
})) };
const base = { clinic: { id: 4, accepted: true, cutoff: at + 500 }, roster, chainTime: at, conflicts: [], proposals: [source] };
const expanded = preferences.map(p => p.slotId === 2 ? { ...p, acceptableSlotIds:[8,10] } : p)
  .concat({slotId:10,slotRevision:1,holder:row(10).holder,kind:"can-help",acceptableSlotIds:[1]});
const back = (data=base, excluded=row(8).holder, prefs=expanded) => recoveryBackup(data,1,excluded,prefs);
const expired = {...base, chainTime: source.expiry, proposals:[{...source,state:"expired"}]};
const resultIds = r => r.cycles.map(c=>c.slots.map(s=>s.id));

test("open or reversibly blocked originals can only produce a draft", () => {
  for (const state of ["open","blocked"]) {
    const got = back({...base, proposals:[{...source,state}]});
    assert.equal(got.state,"draft");
    assert.equal(got.rescued,3);
    assert.deepEqual(resultIds(got),[[1,7,2,10]]);
  }
});

test("an honestly expired or stale proposal enables a replacement without passing approvals", () => {
  for (const data of [expired,{...base,proposals:[{...source,state:"stale"}]}]) {
    const got=back(data);
    assert.equal(got.state,"ready");
    assert.equal(got.rescued,3);
    assert.equal(got.cycles[0].helpers,1);
    assert.deepEqual(resultIds(got),[[1,7,2,10]]);
    assert.ok(got.cycles.flatMap(c=>c.slots).every(slot=>!("approved" in slot)));
  }
  assert.equal(back({...expired,chainTime:source.expiry-1}).state,"draft");
});

test("settled, unreadable, wrong clinic and closed clinic are not replanned", () => {
  for (const proposals of [[],[{...source,state:"settled"}],[{...source,state:"closed"}],[{...source,clinic:5}]]) {
    assert.equal(back({...base,proposals}).state,"unavailable");
  }
  assert.equal(back({...base,chainTime:base.clinic.cutoff}).state,"unavailable");
  assert.equal(canConsiderBackup({...base.clinic,accepted:false},source,at),false);
});

test("untouched booking, revised source preferences, and stray teams are not silently used", () => {
  assert.equal(back(base,row(6).holder).state,"choose");
  assert.deepEqual(resultIds(back(base)),[[1,7,2,10]]);
  const changed = roster.map(slot=>slot.id===2?{...slot,revision:2}:slot);
  assert.equal(back({...base,roster:changed}).rescued,0);
  const unrelated = expanded.concat([
    {slotId:6,slotRevision:1,holder:row(6).holder,kind:"needs-move",acceptableSlotIds:[12]},
    {slotId:12,slotRevision:1,holder:row(12).holder,kind:"needs-move",acceptableSlotIds:[6]},
  ]);
  assert.deepEqual(resultIds(back(base,undefined,unrelated)),[[1,7,2,10]]);
});

test("no valid alternative is honest about who remains without moving the excluded team", () => {
  const got=back(expired,row(8).holder,preferences);
  assert.equal(got.rescued,0);
  assert.deepEqual(got.remaining.map(s=>s.id),[1,2,7]);
});

test("calendar conflict or a related tracked live proposal blocks that backup", () => {
  assert.equal(back({...expired,conflicts:[{fromId:2,fromRevision:1,toId:10,toRevision:1}]}).rescued,0);
  const other = {...source,id:2,moves:[{holder:row(10).holder,gives:row(10),receives:row(5),approved:false},
    {holder:row(5).holder,gives:row(5),receives:row(10),approved:true}]};
  assert.equal(back({...expired,proposals:[...expired.proposals,other]}).rescued,0);
  assert.equal(back({...expired,proposals:[...expired.proposals,{...other,state:"expired"}]}).rescued,3);
});

test("withdrawal releases a captured proposal only, never an arbitrary missing ID", () => {
  const closed={...source,state:"closed",expiry:0,moves:[]};
  const after={...base,proposals:[closed]};
  assert.equal(back(after).state,"unavailable");
  const got=recoveryBackup(after,1,row(8).holder,expanded,source);
  assert.equal(got.state,"ready");
  assert.deepEqual(resultIds(got),[[1,7,2,10]]);
  assert.equal(recoveryBackup(after,1,row(8).holder,expanded,{...source,id:2}).state,"unavailable");
});

test("a changed proposal pin cannot open an actionable replacement", () => {
  const old=expired.proposals[0];
  const revised={...old,moves:old.moves.map((m,i)=>i?m:{...m,gives:{...m.gives,revision:2}})};
  assert.equal(recoveryBackup({...expired,proposals:[revised]},1,row(8).holder,expanded,source).state,"unavailable");
});
