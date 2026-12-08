/**
 * Minimal jQuery compatibility shim for Frappe Desk bundles (`erpnext.bundle.js`,
 * `meta.__js`, `meta.__list_js`, `meta.__calendar_js`).
 *
 * Implements real data utilities (`$.extend`, `$.each`, `$.grep`, `$.map`, `$.isArray`,
 * `$.isPlainObject`, `$.inArray`, `$.Deferred`) while wrapping DOM selector calls `$(...)`
 * in a safe chainable no-op proxy so React + shadcn/ui remains 100% in charge of rendering.
 */

type PlainRecord = Record<string, unknown>;

export interface NoopJQueryCollection {
  readonly length: number;
  [Symbol.iterator](): Iterator<unknown>;
  [method: string]: unknown;
}

export interface JQueryStaticShim {
  (selectorOrFn?: unknown, context?: unknown): NoopJQueryCollection;
  extend: (...args: unknown[]) => unknown;
  each: <T>(
    collection: T[] | Record<string, T> | null | undefined,
    cb: (keyOrIndex: number | string, value: T) => unknown,
  ) => T[] | Record<string, T> | null | undefined;
  grep: <T>(
    arr: T[] | null | undefined,
    predicate: (item: T, index: number) => boolean,
    invert?: boolean,
  ) => T[];
  map: <T, R>(
    collection: T[] | Record<string, T> | null | undefined,
    cb: (item: T, keyOrIndex: number | string) => R | R[] | null | undefined,
  ) => R[];
  isArray: (val: unknown) => val is unknown[];
  isPlainObject: (val: unknown) => val is PlainRecord;
  isFunction: (val: unknown) => val is (...args: unknown[]) => unknown;
  isEmptyObject: (val: unknown) => boolean;
  inArray: <T>(val: T, arr: T[] | null | undefined, fromIndex?: number) => number;
  trim: (str: unknown) => string;
  Deferred: () => JQueryDeferred;
  fn: Record<string, unknown>;
  expr: Record<string, unknown>;
}

export interface JQueryDeferred {
  resolve: (...args: unknown[]) => JQueryDeferred;
  reject: (...args: unknown[]) => JQueryDeferred;
  done: (cb: (...args: unknown[]) => void) => JQueryDeferred;
  fail: (cb: (...args: unknown[]) => void) => JQueryDeferred;
  always: (cb: () => void) => JQueryDeferred;
  then: <T>(onFulfilled?: (...args: unknown[]) => T, onRejected?: (...args: unknown[]) => T) => Promise<T>;
  promise: () => Promise<unknown>;
  state: () => 'pending' | 'resolved' | 'rejected';
}

function isPlainObjectImpl(val: unknown): val is PlainRecord {
  if (val === null || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function createNoopCollection(): NoopJQueryCollection {
  const base: NoopJQueryCollection = {
    length: 0,
    [Symbol.iterator]() {
      return {
        next() {
          return { done: true, value: undefined };
        },
      };
    },
  };

  const proxy: NoopJQueryCollection = new Proxy(base, {
    get(target, prop) {
      if (prop === 'length') return 0;
      if (prop === Symbol.iterator) return target[Symbol.iterator];
      if (prop === 'toArray' || prop === 'get') {
        return () => [];
      }
      if (prop === 'val' || prop === 'text' || prop === 'html' || prop === 'attr') {
        return (...args: unknown[]) => (args.length === 0 ? '' : proxy);
      }
      if (prop === 'hasClass' || prop === 'is') {
        return () => false;
      }
      if (prop === 'each') {
        return () => proxy;
      }
      if (prop === 'ready') {
        return (fn?: unknown) => {
          if (typeof fn === 'function') {
            try {
              (fn as () => void)();
            } catch {
              // Isolated no-op
            }
          }
          return proxy;
        };
      }
      return (..._args: unknown[]) => proxy;
    },
  });

  return proxy;
}

function extendImpl(...args: unknown[]): unknown {
  let deep = false;
  let i = 0;
  let target = args[0];

  if (typeof target === 'boolean') {
    deep = target;
    target = args[1] ?? {};
    i = 2;
  } else {
    target = args[0] ?? {};
    i = 1;
  }

  if (i >= args.length) {
    return target;
  }

  if (typeof target !== 'object' && typeof target !== 'function') {
    target = {};
  }

  const out = target as PlainRecord;

  for (; i < args.length; i += 1) {
    const source = args[i];
    if (source === null || source === undefined || typeof source !== 'object') continue;

    for (const key of Object.keys(source as PlainRecord)) {
      const srcVal = (source as PlainRecord)[key];
      if (srcVal === out) continue;

      if (deep && srcVal !== null && typeof srcVal === 'object' && (Array.isArray(srcVal) || isPlainObjectImpl(srcVal))) {
        const current = out[key];
        const copyIsArray = Array.isArray(srcVal);
        const cloneTarget = copyIsArray
          ? (Array.isArray(current) ? current : [])
          : (isPlainObjectImpl(current) ? current : {});
        out[key] = extendImpl(true, cloneTarget, srcVal);
      } else if (srcVal !== undefined) {
        out[key] = srcVal;
      }
    }
  }

  return out;
}

function eachImpl<T>(
  collection: T[] | Record<string, T> | null | undefined,
  cb: (keyOrIndex: number | string, value: T) => unknown,
): T[] | Record<string, T> | null | undefined {
  if (!collection || typeof cb !== 'function') return collection;
  if (Array.isArray(collection)) {
    for (let i = 0; i < collection.length; i += 1) {
      if (cb.call(collection[i], i, collection[i]) === false) break;
    }
  } else if (typeof collection === 'object') {
    for (const key of Object.keys(collection)) {
      const val = collection[key];
      if (cb.call(val, key, val) === false) break;
    }
  }
  return collection;
}

function grepImpl<T>(
  arr: T[] | null | undefined,
  predicate: (item: T, index: number) => boolean,
  invert = false,
): T[] {
  if (!Array.isArray(arr) || typeof predicate !== 'function') return [];
  const result: T[] = [];
  for (let i = 0; i < arr.length; i += 1) {
    const matched = Boolean(predicate(arr[i], i));
    if (matched !== Boolean(invert)) {
      result.push(arr[i]);
    }
  }
  return result;
}

function mapImpl<T, R>(
  collection: T[] | Record<string, T> | null | undefined,
  cb: (item: T, keyOrIndex: number | string) => R | R[] | null | undefined,
): R[] {
  if (!collection || typeof cb !== 'function') return [];
  const result: R[] = [];
  if (Array.isArray(collection)) {
    for (let i = 0; i < collection.length; i += 1) {
      const mapped = cb.call(collection[i], collection[i], i);
      if (mapped !== null && mapped !== undefined) {
        if (Array.isArray(mapped)) result.push(...mapped);
        else result.push(mapped);
      }
    }
  } else if (typeof collection === 'object') {
    for (const key of Object.keys(collection)) {
      const val = collection[key];
      const mapped = cb.call(val, val, key);
      if (mapped !== null && mapped !== undefined) {
        if (Array.isArray(mapped)) result.push(...mapped);
        else result.push(mapped);
      }
    }
  }
  return result;
}

function createDeferred(): JQueryDeferred {
  let status: 'pending' | 'resolved' | 'rejected' = 'pending';
  let resolvedArgs: unknown[] = [];
  let rejectedArgs: unknown[] = [];
  const doneCbs: ((...args: unknown[]) => void)[] = [];
  const failCbs: ((...args: unknown[]) => void)[] = [];
  const alwaysCbs: (() => void)[] = [];

  let resolvePromise!: (val: unknown) => void;
  let rejectPromise!: (err: unknown) => void;
  const nativePromise = new Promise<unknown>((res, rej) => {
    resolvePromise = res;
    rejectPromise = rej;
  });

  const deferred: JQueryDeferred = {
    resolve(...args: unknown[]) {
      if (status !== 'pending') return deferred;
      status = 'resolved';
      resolvedArgs = args;
      for (const cb of doneCbs) cb(...args);
      for (const cb of alwaysCbs) cb();
      resolvePromise(args.length <= 1 ? args[0] : args);
      return deferred;
    },
    reject(...args: unknown[]) {
      if (status !== 'pending') return deferred;
      status = 'rejected';
      rejectedArgs = args;
      for (const cb of failCbs) cb(...args);
      for (const cb of alwaysCbs) cb();
      rejectPromise(args.length <= 1 ? args[0] : args);
      return deferred;
    },
    done(cb) {
      if (status === 'resolved') cb(...resolvedArgs);
      else doneCbs.push(cb);
      return deferred;
    },
    fail(cb) {
      if (status === 'rejected') cb(...rejectedArgs);
      else failCbs.push(cb);
      return deferred;
    },
    always(cb) {
      if (status !== 'pending') cb();
      else alwaysCbs.push(cb);
      return deferred;
    },
    then(onFulfilled, onRejected) {
      return nativePromise.then(
        onFulfilled ? (v) => onFulfilled(v) : undefined,
        onRejected ? (e) => onRejected(e) : undefined,
      ) as Promise<never>;
    },
    promise() {
      return nativePromise;
    },
    state() {
      return status;
    },
  };

  return deferred;
}

export function createJQueryShim(): JQueryStaticShim {
  const noopCollection = createNoopCollection();

  const jq = ((selectorOrFn?: unknown) => {
    if (typeof selectorOrFn === 'function') {
      try {
        (selectorOrFn as () => void)();
      } catch {
        // Isolated document-ready callback
      }
    }
    return noopCollection;
  }) as JQueryStaticShim;

  jq.extend = extendImpl;
  jq.each = eachImpl;
  jq.grep = grepImpl;
  jq.map = mapImpl;
  jq.isArray = (val: unknown): val is unknown[] => Array.isArray(val);
  jq.isPlainObject = isPlainObjectImpl;
  jq.isFunction = (val: unknown): val is (...args: unknown[]) => unknown => typeof val === 'function';
  jq.isEmptyObject = (val: unknown): boolean => {
    if (!val || typeof val !== 'object') return true;
    return Object.keys(val as PlainRecord).length === 0;
  };
  jq.inArray = <T>(val: T, arr: T[] | null | undefined, fromIndex = 0): number => {
    if (!Array.isArray(arr)) return -1;
    return arr.indexOf(val, fromIndex);
  };
  jq.trim = (str: unknown): string => (str === null || str === undefined ? '' : String(str).trim());
  jq.Deferred = createDeferred;
  jq.fn = {};
  jq.expr = { ':': {} };

  return jq;
}

export function installJQueryShim(target: Record<string, unknown> = globalThis as Record<string, unknown>): JQueryStaticShim {
  const existing = target.jQuery as JQueryStaticShim | undefined;
  if (existing && typeof existing.extend === 'function' && typeof existing.each === 'function') {
    if (!target.$) {
      target.$ = existing;
    }
    return existing;
  }
  const shim = createJQueryShim();
  target.jQuery = shim;
  if (!target.$) {
    target.$ = shim;
  }
  return shim;
}
