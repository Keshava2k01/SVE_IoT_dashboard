-- OEE = actual parts / max possible parts x 100.
-- Max speed of each product's die, in strokes per minute.
ALTER TABLE products ADD COLUMN max_spm numeric(6,1) CHECK (max_spm > 0);

-- Optional: a product that runs at a different max speed on a particular press.
-- Overrides products.max_spm for that press + product pair.
CREATE TABLE press_product_rates (
  id         serial PRIMARY KEY,
  press_id   integer NOT NULL REFERENCES presses(id) ON DELETE CASCADE,
  product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  max_spm    numeric(6,1) NOT NULL CHECK (max_spm > 0),
  UNIQUE (press_id, product_id)
);
