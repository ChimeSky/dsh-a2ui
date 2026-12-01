import { resolveValue } from './binding.js';
import { isPlainObject } from './json.js';
import { dynValue, fail, isDataBinding, isFunctionCall, bindingOrCall } from './schema.js';
const MAX_DEPTH = 8;
const MAX_TERMS = 8;
const MAX_NODES = 64;
const MAX_VALUES = 200;
const COMPARISONS = new Set(['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'includes']);
function scalar(value) {
    return value === null || typeof value === 'string' || typeof value === 'boolean'
        || (typeof value === 'number' && Number.isFinite(value));
}
function fields(input, allowed, path, out) {
    for (const key of Object.keys(input))
        if (!allowed.includes(key))
            fail(out, `${path}/${key}`, 'is not a condition property');
}
export const checkCondition = (input, path, out, context) => {
    const budget = { remaining: MAX_NODES };
    checkTerm(input, path, out, context, 0, budget);
};
function checkTerm(input, path, out, context, depth, budget) {
    if (budget.remaining-- <= 0 || depth > MAX_DEPTH) {
        fail(out, path, 'condition exceeds its depth or term limit');
        return;
    }
    if (typeof input === 'boolean')
        return;
    if (isDataBinding(input)) {
        bindingOrCall(input, path, out, context);
        return;
    }
    if (!isPlainObject(input)) {
        fail(out, path, 'must be a boolean, binding, or condition');
        return;
    }
    const { op } = input;
    if (op === 'not') {
        fields(input, ['op', 'value'], path, out);
        checkTerm(input.value, `${path}/value`, out, context, depth + 1, budget);
        return;
    }
    if (op === 'and' || op === 'or') {
        fields(input, ['op', 'values'], path, out);
        if (!Array.isArray(input.values) || input.values.length < 1 || input.values.length > MAX_TERMS) {
            fail(out, `${path}/values`, `must contain 1 to ${MAX_TERMS} conditions`);
        }
        else
            for (const [i, value] of input.values.entries()) {
                if (budget.remaining < 0)
                    break;
                checkTerm(value, `${path}/values/${i}`, out, context, depth + 1, budget);
            }
        return;
    }
    if (typeof op !== 'string' || !COMPARISONS.has(op)) {
        fail(out, `${path}/op`, 'unknown condition operator');
        return;
    }
    fields(input, ['op', 'left', 'right'], path, out);
    for (const key of ['left', 'right']) {
        const value = input[key];
        if (op === 'includes' && key === 'left' && Array.isArray(value)) {
            if (value.length > MAX_VALUES || !value.every(scalar))
                fail(out, `${path}/left`, 'must be a short array of scalar values');
        }
        else if (scalar(value) || isDataBinding(value) || isFunctionCall(value)) {
            dynValue(value, `${path}/${key}`, out, context);
        }
        else {
            fail(out, `${path}/${key}`, 'must be a scalar, binding, or function call');
        }
    }
}
/** Undefined is indeterminate. Negating it still leaves the condition unknown. */
export function evaluateCondition(input, context) {
    const budget = { remaining: MAX_NODES };
    const read = (term, depth) => {
        if (budget.remaining-- <= 0 || depth > MAX_DEPTH)
            return undefined;
        if (typeof term === 'boolean')
            return term;
        if (isDataBinding(term)) {
            const value = resolveValue(term, context);
            return typeof value === 'boolean' ? value : undefined;
        }
        if (!isPlainObject(term))
            return undefined;
        const { op } = term;
        if (op === 'not') {
            const value = read(term.value, depth + 1);
            return value === undefined ? undefined : !value;
        }
        if (op === 'and' || op === 'or') {
            if (!Array.isArray(term.values) || term.values.length === 0 || term.values.length > MAX_TERMS)
                return undefined;
            const decisive = op === 'or';
            let pending = false;
            for (const item of term.values) {
                const value = read(item, depth + 1);
                if (value === decisive)
                    return decisive;
                pending ||= value === undefined;
            }
            return pending ? undefined : !decisive;
        }
        if (typeof op !== 'string' || !COMPARISONS.has(op))
            return undefined;
        const right = resolveValue(term.right, context);
        const left = resolveValue(term.left, context);
        if (op === 'includes') {
            if (!Array.isArray(left) || left.length > MAX_VALUES || !left.every(scalar) || !scalar(right))
                return undefined;
            return left.includes(right);
        }
        if (!scalar(left) || !scalar(right))
            return undefined;
        if (op === 'eq')
            return left === right;
        if (op === 'ne')
            return left !== right;
        if (typeof left !== 'number' || typeof right !== 'number')
            return undefined;
        if (op === 'lt')
            return left < right;
        if (op === 'lte')
            return left <= right;
        if (op === 'gt')
            return left > right;
        return left >= right;
    };
    return read(input, 0);
}
