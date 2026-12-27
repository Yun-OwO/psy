// 运行：node --test tests/lib.test.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const test = require("node:test");
const assert = require("node:assert/strict");

// lib.js 是普通浏览器脚本，用 vm 在同一上下文加载后即可直接调用其全局函数
vm.runInThisContext(
    fs.readFileSync(path.join(__dirname, "..", "js", "lib.js"), "utf8"),
);

test("split 偶数长度从中间切分", () => {
    assert.deepEqual(split("abcd"), ["ab", "cd"]);
});

test("split 奇数长度前半段更长", () => {
    assert.deepEqual(split("abcde"), ["abc", "de"]);
    assert.deepEqual(split("abcde", false), ["ab", "cde"]);
});

test("split 空串", () => {
    assert.deepEqual(split(""), ["", ""]);
});

test("merge 去重且保序", () => {
    assert.deepEqual(merge(["a", "b"], ["b", "c"]), ["a", "b", "c"]);
});

test("secure 生成指定长度的十六进制串", () => {
    const value = secure(8);
    assert.equal(value.length, 16);
    assert.match(value, /^[0-9a-f]+$/);
});

test("hash 确定性且随输入变化", async () => {
    const a = await hash("text", "salt");
    const b = await hash("text", "salt");
    const c = await hash("text", "other");
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.equal(a.length, 16);
});
