-- Demonstração do mototáxi (que segue DESLIGADO em Orizona até prefeitura, advogado e seguro):
-- um mototaxista novo esperando aprovação (Rafael, login 62900000030) e o Reuber com os dois cadastros aprovados.
insert into auth.users (
  instance_id, id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change,
  phone_change, phone_change_token, email_change_token_current, reauthentication_token
)
values ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-0000-0000-000000000030', 'authenticated', 'authenticated',
  '5562900000030', now(), '{"provider": "phone", "providers": ["phone"]}', '{"full_name": "Rafael Souza (teste)"}',
  now(), now(), '', '', '', '', '', '', '', '')
on conflict (id) do nothing;
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'phone', jsonb_build_object('sub', u.id::text, 'phone', u.phone), now(), now(), now()
from auth.users u where u.id = 'a0000000-0000-0000-0000-000000000030'
  and not exists (select 1 from auth.identities i where i.user_id = u.id);
update public.profiles set full_name = 'Rafael Souza (teste)', city_id = 'c0000000-0000-0000-0000-00000000000a', cpf = '52998224725',
  terms_accepted_at = now(), terms_version = app.terms_version()
where id = 'a0000000-0000-0000-0000-000000000030';

select app.as_server();
insert into public.partners (id, city_id, vehicle, vehicle_model, plate, documents, status, pix_key, contract_accepted_at, created_at, moto_only, work_mode)
values ('a0000000-0000-0000-0000-000000000030', 'c0000000-0000-0000-0000-00000000000a', 'moto', 'Honda CG 160', 'MTX4E21',
  '{"cnh": "a0000000-0000-0000-0000-000000000030/moto-cnh.jpg", "selfie": "a0000000-0000-0000-0000-000000000030/moto-selfie.jpg"}',
  'em_analise', 'rafael@pix.teste', now(), now(), true, 'moto')
on conflict (id) do nothing;

insert into public.moto_pilots (partner_id, city_id, status, birth_date, cnh_category, cnh_first_date, cnh_ear, course_done,
  vehicle_model, vehicle_year, plate, extra_helmet, is_woman, documents, rides_done)
select v.id, 'c0000000-0000-0000-0000-00000000000a', v.status, v.birth, 'A', v.cnh, true, true, v.model, v.year, v.plate, true, false,
  (select jsonb_object_agg(k, v.id::text || '/moto-' || k || '.jpg') from unnest(array['cnh', 'selfie', 'crlv', 'curso', 'antecedentes', 'capacete']) k),
  0
from (values
  ('a0000000-0000-0000-0000-000000000030'::uuid, 'em_analise', date '1994-03-12', date '2016-08-01', 'Honda CG 160', 2022, 'MTX4E21'),
  ('a0000000-0000-0000-0000-000000000011'::uuid, 'aprovado', date '1991-07-20', date '2012-02-10', 'Yamaha Factor 150', 2021, coalesce((select plate from public.partners where id = 'a0000000-0000-0000-0000-000000000011'), 'RBR1A11'))
) v (id, status, birth, cnh, model, year, plate)
where exists (select 1 from public.partners p where p.id = v.id)
on conflict (partner_id) do nothing;

-- Entrar com um toque na demonstração (senha igual às outras contas de teste)
update auth.users set email = 'mototaxista@demo.app.br', encrypted_password = extensions.crypt('demo1234', extensions.gen_salt('bf')),
  email_confirmed_at = now(), raw_app_meta_data = '{"provider": "email", "providers": ["email", "phone"]}'
where id = 'a0000000-0000-0000-0000-000000000030';
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email', jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
from auth.users u where u.id = 'a0000000-0000-0000-0000-000000000030'
  and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email');
