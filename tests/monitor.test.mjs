import { test } from "node:test";
import assert from "node:assert/strict";
import { compareQuote, samplePrice } from "../app/services/price-evidence.ts";
import { allocateCredits, verifiedPack } from "../app/services/credit-policy.ts";

const url = "https://www.example.com/en/products/chair?variant=7";
const product = { price: "99.00", currencyCode: "USD", handle: "chair" };
const check = (answer, item = product, links = [url]) =>
  compareQuote(answer, links, "example.com", item).status;

for (const [text, expected] of [
  ["USD 99", "PASS"], ["$99 USD", "PASS"], ["USD 99.01", "PRICE_MISMATCH"],
  ["Was USD 99, now USD 79", "INCONCLUSIVE"], ["USD 99 or EUR 99", "INCONCLUSIVE"],
  ["USD 79 plus USD 20 shipping", "INCONCLUSIVE"], ["$99", "CURRENCY_AMBIGUOUS"],
  ["CAD 99", "CURRENCY_MISMATCH"], ["No price", "PRICE_NOT_FOUND"],
  ["USD 79–99", "INCONCLUSIVE"],
]) test(text, () => assert.equal(check(text), expected));

test("merchant and product citations required", () => {
  for (const links of [[], ["https://example.com.evil.org/products/chair"], ["https://example.com/products/table"]])
    assert.equal(check("USD 99", product, links), "INCONCLUSIVE");
});
test("variant range does not create or close an issue", () => {
  for (const price of [99, 149, 199])
    assert.equal(check("USD " + price, { ...product, maxPrice: "149" }), "INCONCLUSIVE");
});
test("European and US formats", () => {
  for (const [text, price] of [["129,90 €", "129.90"], ["€1.299,90", "1299.90"], ["EUR 1,299.90", "1299.90"]])
    assert.equal(check(text, { ...product, price, currencyCode: "EUR" }), "PASS");
});
test("sample input preserves model numbers", () => {
  assert.deepEqual(samplePrice("iPhone 16 Pro $999"), { title: "iPhone 16 Pro", price: "999" });
  assert.equal(samplePrice("iPhone 16 Pro"), null);
  assert.equal(samplePrice("chair CAD 99"), null);
});
test("use monthly credits first, never replenish purchased credits", () => {
  assert.deepEqual(allocateCredits(4, 0, 120, 2), { monthly: 2, purchased: 0 });
  assert.deepEqual(allocateCredits(4, 3, 120, 2), { monthly: 1, purchased: 1 });
  let balance = 120;
  for (let i = 0; i < 60; i++) balance -= allocateCredits(4, 4, balance, 2).purchased;
  assert.equal(balance, 0);
  assert.equal(allocateCredits(4, 4, balance, 1), null);
  assert.deepEqual(allocateCredits(4, 0, balance, 2), { monthly: 2, purchased: 0 });
  assert.equal(allocateCredits(4, 3, 0, 2), null);
});
test("reject test, invalid amount, unpaid and non-USD purchases", () => {
  const packs = [{ priceUsd: 9, credits: 40 }, { priceUsd: 19, credits: 120 }];
  const order = { status: "ACTIVE", test: false, price: { currencyCode: "USD", amount: "19.00" } };
  assert.equal(verifiedPack(order, packs, false).credits, 120);
  for (const change of [{ test: true }, { status: "PENDING" }, { price: { amount: 20, currencyCode: "USD" } },
    { price: { amount: 19, currencyCode: "CAD" } }])
    assert.equal(verifiedPack({ ...order, ...change }, packs, false), null);
});

test("a product URL cannot validate a quote mixed with a different merchant", () => {
  assert.equal(check("USD 99", product, [url, "https://other.com/products/chair"]), "INCONCLUSIVE");
  assert.equal(check("USD 99", product, ["https://example.com/products/chair/"]), "PASS");
});
test("reject conflicting symbols and non-sale prices", () => {
  for (const answer of ["€99 USD", "From USD 99", "USD 99/month", "Was USD 99", "Deposit USD 99"])
    assert.equal(check(answer), "INCONCLUSIVE", answer);
});
