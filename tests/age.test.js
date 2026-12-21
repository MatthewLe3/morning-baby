'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ages } = require('../miniprogram/utils/age.js');

test('同一天：实际与矫正月龄均为 0个月0天', () => {
  assert.deepEqual(ages('2026-12-21', 0, '2026-12-21'), {
    actual: '0个月0天',
    corrected: '0个月0天',
  });
});

test('普通日期：实际月龄按出生日计算，矫正月龄按延后起点计算', () => {
  assert.deepEqual(ages('2026-01-15', 10, '2026-03-20'), {
    actual: '2个月5天',
    corrected: '1个月23天',
  });
  assert.deepEqual(ages('2026-01-15', 0, '2026-03-20'), {
    actual: '2个月5天',
    corrected: '2个月5天',
  });
});

test('月末截断：1 月 31 日的整月节点落在 2 月末', () => {
  assert.deepEqual(ages('2026-01-31', 0, '2026-02-28'), {
    actual: '1个月0天',
    corrected: '1个月0天',
  });
  assert.deepEqual(ages('2026-01-31', 0, '2026-03-30'), {
    actual: '1个月30天',
    corrected: '1个月30天',
  });
  assert.deepEqual(ages('2026-01-31', 0, '2026-03-31'), {
    actual: '2个月0天',
    corrected: '2个月0天',
  });
});

test('闰年 2 月 29 日：闰月与平年 2 月末都能正确截断', () => {
  assert.deepEqual(ages('2024-02-29', 0, '2025-02-28'), {
    actual: '12个月0天',
    corrected: '12个月0天',
  });
  assert.deepEqual(ages('2024-02-29', 0, '2024-03-29'), {
    actual: '1个月0天',
    corrected: '1个月0天',
  });
  assert.deepEqual(ages('2024-01-31', 0, '2024-02-29'), {
    actual: '1个月0天',
    corrected: '1个月0天',
  });
});

test('跨年：未满下一个月节点时向上一节点回退', () => {
  assert.deepEqual(ages('2025-12-15', 0, '2026-01-14'), {
    actual: '0个月30天',
    corrected: '0个月30天',
  });
  assert.deepEqual(ages('2025-12-15', 0, '2026-01-15'), {
    actual: '1个月0天',
    corrected: '1个月0天',
  });
});

test('矫正起点未到：显示还差天数，同时保留实际月龄', () => {
  assert.deepEqual(ages('2026-12-01', 20, '2026-12-10'), {
    actual: '0个月9天',
    corrected: '还差11天',
  });
  assert.deepEqual(ages('2026-12-01', 20, '2026-12-20'), {
    actual: '0个月19天',
    corrected: '还差1天',
  });
});

test('到达矫正起点当天：矫正月龄从 0个月0天开始', () => {
  assert.deepEqual(ages('2026-12-01', 20, '2026-12-21'), {
    actual: '0个月20天',
    corrected: '0个月0天',
  });
});

test('矫正起点落在月末：矫正月龄同样按月末截断', () => {
  assert.deepEqual(ages('2026-01-01', 30, '2026-01-30'), {
    actual: '0个月29天',
    corrected: '还差1天',
  });
  assert.deepEqual(ages('2026-01-01', 30, '2026-03-30'), {
    actual: '2个月29天',
    corrected: '1个月30天',
  });
});

test('边界：提前 180 天且今天恰为矫正起点', () => {
  // 2026-01-01 加 180 天为 2026-06-30。
  assert.deepEqual(ages('2026-01-01', 180, '2026-06-30'), {
    actual: '5个月29天',
    corrected: '0个月0天',
  });
});

test('非法日期格式、不存在的日期与非字符串输入均抛错', () => {
  assert.throws(() => ages('2026-2-01', 0, '2026-03-01'), /出生日期/);
  assert.throws(() => ages('2026-02-29', 0, '2026-03-01'), /出生日期/);
  assert.throws(() => ages('2026-04-31', 0, '2026-05-01'), /出生日期/);
  assert.throws(() => ages('2026-13-01', 0, '2026-03-01'), /出生日期/);
  assert.throws(() => ages('2026-00-10', 0, '2026-03-01'), /出生日期/);
  assert.throws(() => ages(20260101, 0, '2026-03-01'), /出生日期/);
  assert.throws(() => ages('2026-01-01', 0, '2026/03/01'), /今天日期/);
  assert.throws(() => ages('2026-01-01', 0, '2026-02-30'), /今天日期/);
  assert.throws(() => ages('2026-01-01', 0, null), /今天日期/);
});

test('今天早于出生日期时抛错', () => {
  assert.throws(() => ages('2026-03-01', 0, '2026-02-28'), /不能早于出生日期/);
});

test('提前天数必须是 0–180 的整数', () => {
  const invalidValues = [-1, 181, 1.5, 30.01, '10', null, undefined, NaN, Infinity, true];
  for (const earlyDays of invalidValues) {
    assert.throws(
      () => ages('2026-01-01', earlyDays, '2026-03-01'),
      /提前天数/,
      `提前天数 ${String(earlyDays)} 应被拒绝`
    );
  }
});
