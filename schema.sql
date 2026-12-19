create extension if not exists pgcrypto;

create table if not exists public.products (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 price numeric(10,2) not null check(price>0),
 category text not null check(category in ('Men''s Ring','Women''s Ring')),
 image_url text not null,
 storage_path text,
 active boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.orders (
 id uuid primary key default gen_random_uuid(),
 product_id uuid references public.products(id) on delete set null,
 product_name text not null,
 unit_price numeric(10,2) not null check(unit_price>0),
 quantity integer not null check(quantity between 1 and 10),
 customer_name text not null,
 phone text not null,
 address text not null,
 status text not null default 'New' check(status in ('New','Confirmed','Shipped','Delivered','Cancelled')),
 created_at timestamptz not null default now()
);
alter table public.products enable row level security;
alter table public.orders enable row level security;
drop policy if exists "Public reads active products" on public.products;
create policy "Public reads active products" on public.products for select to anon, authenticated using (active=true);
drop policy if exists "Customers create orders" on public.orders;
create policy "Customers create orders" on public.orders for insert to anon, authenticated with check (
 length(trim(customer_name)) between 2 and 100 and length(trim(phone)) between 8 and 20
 and length(trim(address)) between 5 and 500
);
insert into storage.buckets(id,name,public) values('ring-photos','ring-photos',true)
on conflict(id) do update set public=true;
drop policy if exists "Anyone can view ring photos" on storage.objects;
create policy "Anyone can view ring photos" on storage.objects for select to anon, authenticated using(bucket_id='ring-photos');
