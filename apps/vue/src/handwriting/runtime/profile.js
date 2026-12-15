(() => {
  'use strict';
  const key = 'roscherk.experiment.v1';
  const ranges = {slant:[-32,30], joins:[0,100], roughness:[0,100], spacing:[0,80], size:[80,120]};
  const defaults = {slant:5, joins:85, roughness:25, spacing:20, size:100, seed:0};
  const dimensions = Object.keys(ranges);
  function read(empty = {}) {
    const profile = {...defaults, forms:{}, locked:[]};
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (!saved || typeof saved !== 'object') return {...profile, ...empty};
      for (const name of dimensions) {
        const value = saved[name], [low,high] = ranges[name];
        if (Number.isFinite(value) && value >= low && value <= high) profile[name] = value;
      }
      const {families,library} = window.PocherkPen;
      if (Object.hasOwn(families,saved.family)) profile.family = saved.family;
      profile.locked = dimensions.filter(k=>Array.isArray(saved.locked) ? saved.locked.includes(k) : profile[k]!==defaults[k]);
      for (const [name,[low,high]] of Object.entries({width:[45,120],rhythm:[0,100],flourish:[0,100]})) {
        if (!Number.isFinite(saved[name]) || saved[name]<low || saved[name]>high) continue;
        profile[name]=saved[name];
        if (Array.isArray(saved.locked) && saved.locked.includes(name)) profile.locked.push(name);
      }
      if (saved.review && ['confirmed','draft'].includes(saved.review.status)) profile.review = saved.review;
      if (Number.isInteger(saved.seed) && saved.seed>=0 && saved.seed<=4294967295) profile.seed = saved.seed;
      for (const [c,options] of Object.entries(library)) {
        const v = saved.forms?.[c];
        if (v===null || (Array.isArray(v) && v.length && v.every(i=>Number.isInteger(i) && i>=0 && i<options.length))) {
          profile.forms[c] = v===null ? null : [...new Set(v)];
        }
      }
    } catch { return {...profile, ...empty}; }
    return profile;
  }
  window.PocherkProfile = {key, dimensions, read};
})();
