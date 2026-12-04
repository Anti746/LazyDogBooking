-- ─────────────────────────────────────────────────────────────────────────────
-- Waitlist (Beach Street Surf Club)
--
-- Run once in Supabase → SQL Editor, AFTER 0001_init.sql and 0003_kids_price.sql.
--
--   • New reservation status 'waitlist'.
--   • The first max_students_per_day people of a day (8) get a guaranteed
--     spot (status 'pending' → they pay → 'confirmed').
--   • A booking that no longer fits that day is saved as 'waitlist' instead
--     of being refused. Waitlisted people don't take up spots and don't pay
--     yet; when a spot opens up, the admin clicks "Offer spot" and the
--     customer gets the payment email.
--   • A group is never split: if 3 people book and only 2 spots are left,
--     the whole group goes on the waitlist.
--
-- Safe to run more than once. Keeps the create_booking signature and grants.
-- ─────────────────────────────────────────────────────────────────────────────

-- In case 0003 wasn't run yet (harmless if it was).
alter table public.course add column if not exists kids_price integer not null default 2000;
alter table public.course add column if not exists kids_age_limit smallint not null default 12;
grant update (kids_price) on public.course to service_role;

-- Allow the new status.
alter table public.reservations drop constraint if exists reservations_status_check;
alter table public.reservations add constraint reservations_status_check
  check (status in ('pending', 'confirmed', 'cancelled', 'waitlist'));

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
  p_total_price       integer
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
  if p_course_date <= current_date or p_course_time not in ('08:30', '10:00') then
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
    waiver_accepted_at, waiver_version, status
  ) values (
    v_ref, p_customer_name, p_customer_phone, nullif(p_customer_email, ''),
    p_course_date, p_course_time, v_course.name, v_course.price, v_people,
    p_subtotal, p_discount, p_total_price, nullif(p_special_requests, ''),
    now(), p_waiver_version, v_status
  ) returning id into v_id;

  insert into public.participants (reservation_id, position, gender, age, weight_kg, swimmer)
  select v_id, ord::smallint, p->>'gender', (p->>'age')::smallint, (p->>'weight_kg')::smallint, (p->>'swimmer')::boolean
    from jsonb_array_elements(p_participants) with ordinality as t(p, ord);

  return jsonb_build_object('id', v_id, 'order_ref', v_ref, 'total_price', p_total_price, 'status', v_status);
end;
$$;
