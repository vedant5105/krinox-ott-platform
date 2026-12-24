-- KRIINOX CSxStore automatic provider ordering fields
alter table public.orders
  add column if not exists provider_service_id text,
  add column if not exists provider_order_id text,
  add column if not exists activation_email_required boolean not null default false,
  add column if not exists fulfillment_status text not null default 'not_started',
  add column if not exists fulfillment_message text;
alter table public.orders
  add column if not exists provider_status text,
  add column if not exists delivery_ciphertext text,
  add column if not exists delivery_iv text;
