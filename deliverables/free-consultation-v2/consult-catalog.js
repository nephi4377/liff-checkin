/** 與 workers/tanxin-consult-intake/src/consult-catalog.ts 同步（預算十階等）。 */
(function (root) {
  'use strict';

  var QUIZ_HOUSE_TO_TYPE = {
    new_building: 'elevator_low',
    new_build: 'elevator_low',
    elevator: 'elevator_low',
    highrise: 'elevator_high',
    high_rise: 'elevator_high',
    apartment: 'apt',
    apt: 'apt',
    terrace: 'terrace',
    townhouse: 'terrace',
    old_building: 'terrace',
    old_house: 'terrace',
    commercial: 'commercial',
    office: 'commercial',
  };

  var QUIZ_HOUSE_TO_AGE = {
    looking: 'presale',
    looking_for: 'presale',
    presale: 'presale',
    new: 'new',
    new_building: 'new',
  };

  var QUIZ_STYLE_LABELS = {
    nordic: '北歐簡約',
    modern: '現代簡約',
    japan: '日式禪風',
    wabi: '侘寂自然',
    industrial: '工業 Loft',
    classical: '古典歐式',
    luxury: '輕奢精品',
    warm: '溫馨木質',
    minimal: '極簡留白',
  };

  var QUIZ_STORAGE_LABELS = {
    basic: '基本收納',
    more: '收納量偏大',
    heavy: '收納需求多',
    walk_in: '需要更衣室',
    entryway: '玄關收納優先',
    kids: '兒童房收納',
  };

  var QUIZ_HOUSE_LABELS = {
    new_building: '電梯華廈（新成／新建）',
    new_build: '電梯華廈（新成／新建）',
    elevator: '電梯華廈',
    highrise: '電梯大樓',
    high_rise: '電梯大樓',
    apartment: '公寓／華廈',
    apt: '公寓／華廈',
    terrace: '透天住宅',
    townhouse: '透天住宅',
    old_building: '老屋／透天',
    old_house: '老屋／透天',
    commercial: '商業空間',
    office: '商業空間',
    looking: '還在找房／預售階段',
    looking_for: '還在找房／預售階段',
  };

  root.TANXIN_CONSULT_CATALOG = {
    QUIZ_HOUSE_TO_TYPE: QUIZ_HOUSE_TO_TYPE,
    QUIZ_HOUSE_TO_AGE: QUIZ_HOUSE_TO_AGE,
    QUIZ_STYLE_LABELS: QUIZ_STYLE_LABELS,
    QUIZ_STORAGE_LABELS: QUIZ_STORAGE_LABELS,
    QUIZ_HOUSE_LABELS: QUIZ_HOUSE_LABELS,
  };
})(typeof window !== 'undefined' ? window : globalThis);