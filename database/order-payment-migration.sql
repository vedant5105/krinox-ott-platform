alter table public.orders
  add column if not exists customer_whatsapp text,
  add column if not exists payment_method text,
  add column if not exists transaction_id text;

alter table public.orders
  drop constraint if exists orders_payment_method_check;

alter table public.orders
  add constraint orders_payment_method_check
  check (
    payment_method is null
    or payment_method in ('FamPay', 'USDT (BEP-20)')
  );

create index if not exists orders_created_at_desc_idx
  on public.orders (created_at desc);
