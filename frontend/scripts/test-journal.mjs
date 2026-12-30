import test from 'node:test';
import assert from 'node:assert/strict';
import { fromEntry, matches, pendingTrades } from '../src/utils/journal.mjs';

test('pending trades exclude links on older pages and keep duplicate-looking fills distinct', () => {
  const trades = Array.from({ length: 12 }, (_, i) => ({ id: i+1, symbol: 'TCS' }));
  const pending = pendingTrades(trades, [{tradeId:'1'}], ['2','2']);
  assert.equal(pending.length,10);
  assert.equal(pending[0].id,3);
});
test('search respects trade action, note text and tags', () => {
  assert.ok(matches({symbol:'TCS',action:'sell'},'tc','SELL'));
  assert.ok(!matches({action:'SELL'},'','BUY'));
  assert.ok(matches({tags:['Breakout']},'break',''));
  assert.ok(matches({lessonsLearned:'Wait'},'wait',''));
});
test('editing preserves zero confidence and omits database metadata', () => {
  const draft = fromEntry({id:1,side:null,confidenceScore:0,notes:null,tags:['one','two'],tradeId:7});
  assert.equal(draft.confidenceScore,0);
  assert.equal(draft.side,'');
  assert.equal(draft.tags,'one, two');
  assert.equal(draft.tradeId,7);
  assert.equal(draft.notes,'');
  assert.ok(!('id' in draft));
});
