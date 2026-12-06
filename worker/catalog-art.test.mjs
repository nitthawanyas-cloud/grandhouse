import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {catalogArtKey, catalogArtPosition} from './catalog-art.js';
import {catalogGroup} from './catalog-groups.js';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const atlas = JSON.parse(read('./catalog-art-atlas.json'));
const {products} = JSON.parse(read('./seed.json'));
const artFor = (product) => catalogArtKey(product, catalogGroup(product));

test('each seeded product resolves to a valid crop from a packaged sprite', () => {
  for (const product of products) {
    const key = artFor(product);
    const crop = catalogArtPosition(key, atlas);
    assert.ok(crop, `${product.id} ${product.name}: ${key}`);
    assert.ok(crop.x >= 0 && crop.x <= 100 && crop.y >= 0 && crop.y <= 100);
    assert.ok(existsSync(new URL(`../public/product-catalog-art/v1-${crop.sheet}.webp`, import.meta.url)));
  }
});

test('similar products and the items in the mobile reference resolve to their specific artwork', () => {
  for (const [id, key] of [
    ['XL_GRAND_3', 'pork-ribs'],
    ['XL_GRAND_4', 'garlic'],
    ['XL_GRAND_5', 'fried-garlic'],
    ['XL_GRAND_6', 'thai-garlic'],
    ['XL_GRAND_8', 'black-tray'],
  ]) {
    assert.equal(artFor(products.find((p) => p.id === id)), key);
  }
  assert.equal(artFor({name:'มะม่วงแช่บ๊วย', category:'ผลไม้'}), 'pickled-fruit');
  assert.equal(artFor({name:'ข้าวผัดปู', category:'อาหาร'}), 'crab-rice');
  assert.equal(artFor({name:'ผัดซีอิ้ว', category:'อาหาร'}), 'flat-noodles');
  assert.equal(artFor({name:'ข้าวไรเบอรี่(ไม่สุก)', category:'อาหาร'}), 'riceberry-raw');
  assert.equal(artFor({name:'สินค้าใหม่', category:'วัตถุดิบ'}), 'vegetables');
});

test('uploaded photos display over the generated art with a fallback available', () => {
  const portal = read('./portal.html');
  const inline = portal.slice(portal.indexOf('function productPhotoUrl('), portal.indexOf('function productThumb('));
  const context = vm.createContext({
    catalogArtKey, catalogArtPosition, catalogArtAtlas: atlas, catalogGroup,
    esc: String, URLSearchParams, productArt: () => 'leaf',
  });
  const render = vm.runInContext(inline + '\nproductThumbContent', context);
  const product = products.find((p) => p.id === 'XL_GRAND_4');
  const generated = render(product);
  assert.match(generated, /v1-proteins\.webp.*background-position:25% 0%/);
  assert.doesNotMatch(generated, /<img/);
  const withPhoto = render(product, 2);
  assert.ok(withPhoto.indexOf('product-thumb-art') < withPhoto.indexOf('<img'));
  assert.match(withPhoto, /\/api\/central\/product-photos\?id=XL_GRAND_4&v=2/);
});
