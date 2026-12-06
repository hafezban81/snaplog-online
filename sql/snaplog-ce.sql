-- SnapLog: CE (quotation) tab. Run once in Supabase SQL Editor before using CE.
-- Adds one optional JSON column, same shape as the WCF column.
alter table snaplog_projects add column if not exists ce jsonb;
