-- 0012_drink_cost.sql
-- Optional buying cost per stock unit (bottle/pack/barrel) for gross-profit estimates.
ALTER TABLE drinks ADD COLUMN cost INTEGER NOT NULL DEFAULT 0;
