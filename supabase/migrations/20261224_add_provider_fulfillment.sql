-- KRIINOX CSxStore automatic provider ordering fields
alter table public.orders
  add column if not exists provider_service_id text,
  add column if not exists provider_order_id text,
  add column if not exists fulfillment_status text not null default 'not_started',
  add column if not exists fulfillment_message text;
