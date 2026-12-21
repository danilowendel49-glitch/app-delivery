-- Demonstração: as pessoas de teste também entram com e-mail e senha (sem SMS).
-- Só para o projeto de demonstração. Senha de todas: demo1234
update auth.users u set
  email = d.email,
  encrypted_password = extensions.crypt('demo1234', extensions.gen_salt('bf')),
  email_confirmed_at = now(),
  raw_app_meta_data = '{"provider": "email", "providers": ["email", "phone"]}'
from (values
  ('a0000000-0000-0000-0000-000000000001'::uuid, 'rede@demo.app.br'),
  ('a0000000-0000-0000-0000-000000000002'::uuid, 'cidade@demo.app.br'),
  ('a0000000-0000-0000-0000-000000000010'::uuid, 'operador@demo.app.br'),
  ('a0000000-0000-0000-0000-000000000004'::uuid, 'loja@demo.app.br'),
  ('a0000000-0000-0000-0000-000000000006'::uuid, 'cliente@demo.app.br'),
  ('a0000000-0000-0000-0000-000000000008'::uuid, 'entregador@demo.app.br'),
  ('a0000000-0000-0000-0000-000000000011'::uuid, 'entregador2@demo.app.br')
) as d (id, email)
where u.id = d.id;

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), now(), now(), now()
from auth.users u
where u.email like '%@demo.app.br'
  and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email');

-- As pessoas da demonstração já aceitaram os termos provisórios: quem testa entra direto,
-- sem cair na tela "Antes de continuar" a cada login. Contas novas continuam passando pelo aceite.
update public.profiles p set terms_accepted_at = now(), terms_version = app.terms_version()
from auth.users u
where u.id = p.id and u.email like '%@demo.app.br';
