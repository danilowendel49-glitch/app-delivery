-- Canal novo das campanhas: e-mail. Fica num arquivo só dele porque valor novo de enum
-- não pode ser usado na mesma transação em que é criado.
alter type public.campaign_channel add value if not exists 'email';
