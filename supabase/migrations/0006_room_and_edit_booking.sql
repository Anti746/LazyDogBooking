-- ─────────────────────────────────────────────────────────────────────────────
-- Beach Street room + editing bookings (Beach Street Surf Club)
--
-- Run once in Supabase → SQL Editor, AFTER 0005_same_day_goa_time.sql —
-- and BEFORE the matching app version goes live.
--
--   1. New column reservations.staying_room: the guest's room number when
--      they're staying at Beach Street (null = not staying there).
--      create_booking gets an optional last parameter p_staying_room.
--   2. New function update_booking: the admin can edit a booking (contact
--      details, date/time, room, notes and the participants — e.g. remove a
--      child who dropped out). The price is recalculated by the app; the day's
--      capacity is re-checked for bookings that hold a spot.
--
-- Safe to run more than once.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.reservations add column if not exists staying_room text
  check (staying_room is null or length(staying_room) between 1 and 20);

-- The admin may now edit these columns (only through update_booking below,
-- which runs as its owner; this grant is not needed by it but keeps
-- service_role's column list in step with the table).
grant update (customer_name, customer_phone, customer_email, course_date, course_time,
              number_of_people, subtotal, discount, total_price, special_requests, staying_room)
  on public.reservations to service_role;

-- ── 1. create_booking with the room number ─────────────────────────────────
-- Replace the old 12-parameter version (an overload would be ambiguous).
drop function if exists public.create_booking(text, text, text, date, text, jsonb, text, text, integer, integer, integer, integer);

create or replace function public.create_booking(
  p_customer_name     text,
  p_customer_phone    text,
  p_customer_email    text,
  p_course_date       date,
  p_course_time       text,
  p_participants      jsonb,     -- [{gender, age, weight_kg, swimmer}, …]
  p_special_requests  text,
  p_waiver_version    text,
  p_price_per_person  integer,   -- what the server priced with; must still match
  p_subtotal          integer,
  p_discount          integer,
  p_total_price       integer,
  p_staying_room      text default null  -- room number at Beach Street, null = not staying
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_course   public.course;
  v_cap      integer;
  v_booked   integer;
  v_people   integer;
  v_adults   integer;
  v_kids     integer;
  v_discount integer;
  v_status   text;
  v_id       uuid;
  v_ref      text;
begin
  if jsonb_typeof(p_participants) <> 'array' then
    raise exception 'INVALID_PARTICIPANTS';
  end if;
  v_people := jsonb_array_length(p_participants);
  if v_people < 1 or v_people > 8 then
    raise exception 'INVALID_PARTICIPANTS';
  end if;

  -- Serialise bookings for the same day, so the capacity check can't race.
  perform pg_advisory_xact_lock(hashtextextended('lazydog-booking:' || p_course_date::text, 0));

  select * into v_course from public.course limit 1;
  if v_course is null or not v_course.is_active then
    raise exception 'BOOKINGS_CLOSED';
  end if;
  if v_course.price <> p_price_per_person then
    raise exception 'PRICE_CHANGED';
  end if;
  -- Bookable until the lesson starts, in Goa time (IST) — also on the day itself.
  if p_course_time not in ('08:30', '10:00')
     or (p_course_date + p_course_time::time) <= (now() at time zone 'Asia/Kolkata') then
    raise exception 'INVALID_BOOKING_DATE_OR_TIME';
  end if;

  -- Under kids_age_limit → kids price; from that age on → adult price.
  -- 10% group discount on the adult part when 3+ adults (kids don't count).
  select count(*) filter (where (p->>'age')::integer <  v_course.kids_age_limit),
         count(*) filter (where (p->>'age')::integer >= v_course.kids_age_limit)
    into v_kids, v_adults
    from jsonb_array_elements(p_participants) as t(p);
  v_discount := case when v_adults >= 3 then round((v_adults * v_course.price)::numeric * 0.10)::integer else 0 end;
  if p_subtotal <> v_adults * v_course.price + v_kids * v_course.kids_price
     or p_discount <> v_discount
     or p_total_price <> p_subtotal - p_discount then
    raise exception 'INVALID_PRICE';
  end if;

  -- Guaranteed spots: only pending + confirmed bookings count.
  select max_students_per_day into v_cap from public.settings limit 1;
  select coalesce(sum(number_of_people), 0) into v_booked
    from public.reservations
   where course_date = p_course_date and status in ('pending', 'confirmed');
  v_status := case when v_booked + v_people > v_cap then 'waitlist' else 'pending' end;

  v_ref := 'LD-' || upper(left(replace(gen_random_uuid()::text, '-', ''), 8));

  insert into public.reservations (
    order_ref, customer_name, customer_phone, customer_email,
    course_date, course_time, course_name, price_per_person, number_of_people,
    subtotal, discount, total_price, special_requests,
    waiver_accepted_at, waiver_version, status, staying_room
  ) values (
    v_ref, p_customer_name, p_customer_phone, nullif(p_customer_email, ''),
    p_course_date, p_course_time, v_course.name, v_course.price, v_people,
    p_subtotal, p_discount, p_total_price, nullif(p_special_requests, ''),
    now(), p_waiver_version, v_status, nullif(btrim(p_staying_room), '')
  ) returning id into v_id;

  insert into public.participants (reservation_id, position, gender, age, weight_kg, swimmer)
  select v_id, ord::smallint, p->>'gender', (p->>'age')::smallint, (p->>'weight_kg')::smallint, (p->>'swimmer')::boolean
    from jsonb_array_elements(p_participants) with ordinality as t(p, ord);

  return jsonb_build_object('id', v_id, 'order_ref', v_ref, 'total_price', p_total_price, 'status', v_status);
end;
$$;

revoke all on function public.create_booking(text, text, text, date, text, jsonb, text, text, integer, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.create_booking(text, text, text, date, text, jsonb, text, text, integer, integer, integer, integer, text) to service_role;

-- ── 2. update_booking (admin) ──────────────────────────────────────────────
create or replace function public.update_booking(
  p_id                uuid,
  p_customer_name     text,
  p_customer_phone    text,
  p_customer_email    text,
  p_course_date       date,
  p_course_time       text,
  p_participants      jsonb,     -- [{gender, age, weight_kg, swimmer}, …]
  p_special_requests  text,
  p_staying_room      text,
  p_subtotal          integer,
  p_discount          integer,
  p_total_price       integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res    public.reservations;
  v_cap    integer;
  v_booked integer;
  v_people integer;
begin
  if jsonb_typeof(p_participants) <> 'array' then
    raise exception 'INVALID_PARTICIPANTS';
  end if;
  v_people := jsonb_array_length(p_participants);
  if v_people < 1 or v_people > 8 then
    raise exception 'INVALID_PARTICIPANTS';
  end if;
  if p_course_time not in ('08:30', '10:00') then
    raise exception 'INVALID_BOOKING_DATE_OR_TIME';
  end if;
  if p_subtotal < 0 or p_discount < 0 or p_total_price <> p_subtotal - p_discount then
    raise exception 'INVALID_PRICE';
  end if;

  select * into v_res from public.reservations where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  -- Same per-day lock as create_booking, so a booking and an edit can't race.
  perform pg_advisory_xact_lock(hashtextextended('lazydog-booking:' || p_course_date::text, 0));

  -- A booking that holds a spot must still fit the (new) day.
  if v_res.status in ('pending', 'confirmed') then
    select max_students_per_day into v_cap from public.settings limit 1;
    select coalesce(sum(number_of_people), 0) into v_booked
      from public.reservations
     where course_date = p_course_date and status in ('pending', 'confirmed') and id <> p_id;
    if v_booked + v_people > v_cap then
      raise exception 'CAPACITY:%:%', greatest(v_cap - v_booked, 0), v_cap;
    end if;
  end if;

  update public.reservations set
    customer_name    = p_customer_name,
    customer_phone   = p_customer_phone,
    customer_email   = nullif(p_customer_email, ''),
    course_date      = p_course_date,
    course_time      = p_course_time,
    number_of_people = v_people,
    subtotal         = p_subtotal,
    discount         = p_discount,
    total_price      = p_total_price,
    special_requests = nullif(p_special_requests, ''),
    staying_room     = nullif(btrim(p_staying_room), ''),
    updated_at       = now()
  where id = p_id;

  delete from public.participants where reservation_id = p_id;
  insert into public.participants (reservation_id, position, gender, age, weight_kg, swimmer)
  select p_id, ord::smallint, p->>'gender', (p->>'age')::smallint, (p->>'weight_kg')::smallint, (p->>'swimmer')::boolean
    from jsonb_array_elements(p_participants) with ordinality as t(p, ord);

  return jsonb_build_object('id', p_id, 'total_price', p_total_price);
end;
$$;

revoke all on function public.update_booking(uuid, text, text, text, date, text, jsonb, text, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.update_booking(uuid, text, text, text, date, text, jsonb, text, text, integer, integer, integer) to service_role;
