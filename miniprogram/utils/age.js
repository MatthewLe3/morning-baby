'use strict';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_EARLY_DAYS = 180;

/**
 * 构造 UTC 零点的日期，避免运行环境时区与夏令时影响日期差。
 * 使用 setUTCFullYear 而不是 Date.UTC，确保 0–99 年不会被映射到 1900 年代。
 */
function utcDate(year, monthIndex, day) {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, monthIndex, day);
  return date;
}

function fail(ErrorType, message) {
  const error = new ErrorType(message);
  // 标记为可向用户展示的校验错误；云函数据此区分业务提示与内部异常。
  error.expose = true;
  return error;
}

function parseDate(value, label) {
  if (typeof value !== 'string') {
    throw fail(TypeError, `${label} 必须是 YYYY-MM-DD 格式的字符串`);
  }

  const match = DATE_PATTERN.exec(value);
  if (!match) {
    throw fail(RangeError, `${label} 必须是 YYYY-MM-DD 格式的有效日期`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = utcDate(year, month - 1, day);

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw fail(RangeError, `${label} 不是有效的公历日期`);
  }

  return date;
}

function daysInMonth(year, monthIndex) {
  // 下个月的第 0 天就是当前月的最后一天。
  return utcDate(year, monthIndex + 1, 0).getUTCDate();
}

/**
 * 在 start 上增加若干个公历月；目标月份没有对应日时截断到月末。
 * 例如 1 月 31 日加 1 个月为 2 月 28 日（闰年为 2 月 29 日）。
 */
function addMonthsClamped(start, months) {
  const totalMonths = start.getUTCFullYear() * 12 + start.getUTCMonth() + months;
  const year = Math.floor(totalMonths / 12);
  const monthIndex = totalMonths - year * 12;
  const day = Math.min(start.getUTCDate(), daysInMonth(year, monthIndex));
  return utcDate(year, monthIndex, day);
}

/**
 * 计算 start 到 end 的整月数与剩余天数，要求 end 不早于 start。
 */
function calendarDuration(start, end) {
  let months =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth());

  let anchor = addMonthsClamped(start, months);
  if (anchor.getTime() > end.getTime()) {
    months -= 1;
    anchor = addMonthsClamped(start, months);
  }

  const days = Math.floor((end.getTime() - anchor.getTime()) / MS_PER_DAY);
  return `${months}个月${days}天`;
}

/**
 * 计算宝宝的实际月龄与纠正月龄。
 *
 * @param {string} birthday 出生日期，格式 YYYY-MM-DD
 * @param {number} earlyDays 提前出生天数，0–180 的整数，足月填 0
 * @param {string} today 今天日期，格式 YYYY-MM-DD
 * @returns {{ actual: string, corrected: string }}
 */
function ages(birthday, earlyDays, today) {
  const birth = parseDate(birthday, '出生日期');
  const current = parseDate(today, '今天日期');

  if (
    typeof earlyDays !== 'number' ||
    !Number.isInteger(earlyDays) ||
    earlyDays < 0 ||
    earlyDays > MAX_EARLY_DAYS
  ) {
    throw fail(RangeError, '提前天数必须是 0–180 的整数');
  }

  if (current.getTime() < birth.getTime()) {
    throw fail(RangeError, '今天日期不能早于出生日期');
  }

  const actual = calendarDuration(birth, current);
  const correctedStart = new Date(birth.getTime() + earlyDays * MS_PER_DAY);

  if (correctedStart.getTime() > current.getTime()) {
    const remainingDays = Math.round((correctedStart.getTime() - current.getTime()) / MS_PER_DAY);
    return { actual, corrected: `还差${remainingDays}天` };
  }

  return { actual, corrected: calendarDuration(correctedStart, current) };
}

module.exports = { ages };
