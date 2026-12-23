'use strict';

const { ages } = require('../../utils/age');
const store = require('../../utils/store');

const MIN_EARLY_DAYS = 0;
const MAX_EARLY_DAYS = 180;
const MAX_NOTE_LENGTH = 300;

const ROLE_META = {
  admin: {
    label: '管理员',
    hint: '你是管理员，可以更新并保存宝宝档案。',
  },
  carer: {
    label: '照护者',
    hint: '家庭成员可以共同更新档案。',
  },
  viewer: {
    label: '仅查看',
    hint: '家庭成员可以共同更新档案。',
  },
};

const EMPTY_AGE_HINT = '填写出生日期和提前天数后，这里会自动算出双月龄。';

function toText(value) {
  return value == null ? '' : String(value);
}

function parseEarlyDays(value) {
  const text =
    typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (!/^\d+$/.test(text)) return null;

  const days = Number(text);
  if (!Number.isInteger(days) || days < MIN_EARLY_DAYS || days > MAX_EARLY_DAYS) return null;
  return days;
}

function clampedEarlyDays(value) {
  const parsed = parseEarlyDays(value);
  if (parsed !== null) return parsed;

  const digits = parseInt(typeof value === 'string' ? value : '', 10);
  if (!Number.isFinite(digits)) return MIN_EARLY_DAYS;
  return Math.min(MAX_EARLY_DAYS, Math.max(MIN_EARLY_DAYS, digits));
}

function toEarlyDaysInput(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  return '0';
}

function formatEarlyDaysLabel(days) {
  if (days === 0) return '足月出生 · 提前 0 天';
  return `提前 ${days} 天出生`;
}

function formatToday(value) {
  const text = typeof value === 'string' ? value : '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return text;
  return `${match[1]}年${Number(match[2])}月${Number(match[3])}日`;
}

function buildAgeView(birthday, earlyDays, today) {
  const parsedEarlyDays = parseEarlyDays(earlyDays);
  const earlyDaysLabel =
    parsedEarlyDays === null ? '提前天数待完善' : formatEarlyDaysLabel(parsedEarlyDays);

  if (!birthday) {
    return {
      actual: '待填写',
      actualReady: false,
      corrected: '—',
      pending: false,
      correctedNote: earlyDaysLabel,
      hint: EMPTY_AGE_HINT,
    };
  }

  try {
    // 提前天数暂时无效时，仍用 0 计算实际月龄；纠正月龄保持待完善。
    const result = ages(birthday, parsedEarlyDays === null ? 0 : parsedEarlyDays, today);

    if (parsedEarlyDays === null) {
      return {
        actual: result.actual,
        actualReady: true,
        corrected: '—',
        pending: false,
        correctedNote: '提前天数待完善',
        hint: '提前天数请填写 0–180 的整数，纠正月龄才会显示。',
      };
    }

    const pending = result.corrected.indexOf('还差') === 0;
    return {
      actual: result.actual,
      actualReady: true,
      corrected: result.corrected,
      pending,
      correctedNote: earlyDaysLabel,
      hint: pending ? '扣除提前出生的天数后，暂未满一天。' : '',
    };
  } catch (error) {
    return {
      actual: '—',
      actualReady: false,
      corrected: '—',
      pending: false,
      correctedNote: earlyDaysLabel,
      hint: '请检查出生日期是否正确，且不能晚于今天。',
    };
  }
}

function makePreview(form, today) {
  const parsedEarlyDays = parseEarlyDays(form.earlyDays);
  const current = clampedEarlyDays(form.earlyDays);

  return {
    age: buildAgeView(form.birthday, form.earlyDays, today),
    canDecrease: current > MIN_EARLY_DAYS,
    canIncrease: current < MAX_EARLY_DAYS,
    earlyDaysText:
      parsedEarlyDays === null ? '待填写（0–180 天）' : formatEarlyDaysLabel(parsedEarlyDays),
    noteLength: toText(form.note).length,
  };
}

function getErrorMessage(error, fallback) {
  const raw = error && typeof error.message === 'string' ? error.message.trim() : '';
  if (!raw) return fallback;
  return raw.length > 36 ? `${raw.slice(0, 35)}…` : raw;
}

function toastError(message) {
  wx.showToast({ title: message, icon: 'none', duration: 2400 });
}

Page({
  ...require('../../utils/share'),
  data: {
    role: 'viewer',
    roleLabel: ROLE_META.viewer.label,
    roleHint: ROLE_META.viewer.hint,
    canEdit: false,
    today: '',
    todayLabel: '',
    form: {
      name: '',
      birthday: '',
      earlyDays: '0',
      note: '',
    },
    age: {
      actual: '待填写',
      actualReady: false,
      corrected: '—',
      pending: false,
      correctedNote: formatEarlyDaysLabel(0),
      hint: EMPTY_AGE_HINT,
    },
    canDecrease: false,
    canIncrease: true,
    earlyDaysText: formatEarlyDaysLabel(0),
    noteLength: 0,
    focusField: '',
    saving: false,
  },

  onShow() {
    const state = store.getState() || {};
    const baby = state.baby || {};
    const role = Object.prototype.hasOwnProperty.call(ROLE_META, state.role)
      ? state.role
      : 'viewer';
    const today = store.today();
    const form = {
      name: toText(baby.name),
      birthday: toText(baby.birthday),
      earlyDays: toEarlyDaysInput(baby.earlyDays),
      note: toText(baby.note),
    };

    this.setData(
      Object.assign(
        {
          role,
          roleLabel: ROLE_META[role].label,
          roleHint: ROLE_META[role].hint,
          canEdit: state.status === 'ready' && !!ROLE_META[state.role],
          today,
          todayLabel: formatToday(today),
          form,
          focusField: '',
          saving: false,
        },
        makePreview(form, today)
      )
    );
  },

  applyFormPatch(patch) {
    const nextForm = Object.assign({}, this.data.form, patch);
    const nextData = makePreview(nextForm, this.data.today);
    Object.keys(patch).forEach((key) => {
      nextData[`form.${key}`] = patch[key];
    });
    this.setData(nextData);
  },

  onNameInput(event) {
    if (!this.data.canEdit) return;
    this.applyFormPatch({ name: toText(event.detail.value) });
  },

  onBirthdayChange(event) {
    if (!this.data.canEdit) return;
    this.applyFormPatch({ birthday: toText(event.detail.value) });
    this.setData({ focusField: '' });
  },

  onEarlyDaysInput(event) {
    if (!this.data.canEdit) return;
    const value = toText(event.detail.value)
      .replace(/[^\d]/g, '')
      .slice(0, 3);
    this.applyFormPatch({ earlyDays: value });
  },

  onEarlyDaysBlur() {
    if (!this.data.canEdit) return;
    const raw = this.data.form.earlyDays;
    const normalized = parseEarlyDays(raw) === null ? raw : String(Number(raw));
    this.applyFormPatch({ earlyDays: normalized });
    if (this.data.focusField) this.setData({ focusField: '' });
  },

  onStepEarlyDays(event) {
    if (!this.data.canEdit || this.data.saving) return;
    const step = Number(event.currentTarget.dataset.step);
    if (step !== -1 && step !== 1) return;

    const current = clampedEarlyDays(this.data.form.earlyDays);
    const next = Math.min(MAX_EARLY_DAYS, Math.max(MIN_EARLY_DAYS, current + step));
    this.applyFormPatch({ earlyDays: String(next) });
  },

  onNoteInput(event) {
    if (!this.data.canEdit) return;
    const note = toText(event.detail.value).slice(0, MAX_NOTE_LENGTH);
    this.applyFormPatch({ note });
  },

  onFieldFocus(event) {
    if (!this.data.canEdit) return;
    const field = toText(event.currentTarget.dataset.field);
    if (field && this.data.focusField !== field) {
      this.setData({ focusField: field });
    }
  },

  onFieldBlur(event) {
    const field = toText(event.currentTarget.dataset.field);
    if (field && this.data.focusField === field) {
      this.setData({ focusField: '' });
    }
  },

  validateForm() {
    const name = toText(this.data.form.name).trim();
    if (!name) return { error: '请先填写宝宝昵称' };

    const birthday = toText(this.data.form.birthday).trim();
    if (!birthday) return { error: '请选择宝宝的出生日期' };

    const earlyDays = parseEarlyDays(this.data.form.earlyDays);
    if (earlyDays === null) return { error: '提前天数请填写 0–180 的整数' };

    try {
      ages(birthday, earlyDays, store.today());
    } catch (error) {
      return { error: getErrorMessage(error, '请检查出生日期，不能晚于今天') };
    }

    return {
      payload: {
        name,
        birthday,
        earlyDays,
        note: toText(this.data.form.note).trim(),
      },
    };
  },

  async onSave() {
    if (!this.data.canEdit || this.data.saving) return;

    const result = this.validateForm();
    if (result.error) {
      toastError(result.error);
      return;
    }

    this.setData({ saving: true });
    try {
      await store.saveBaby(result.payload);
      wx.showToast({ title: '档案已保存', icon: 'success', duration: 1400 });
      wx.navigateBack({ delta: 1 });
    } catch (error) {
      this.setData({ saving: false });
      toastError(getErrorMessage(error, '保存失败，请稍后重试'));
    }
  },
});
