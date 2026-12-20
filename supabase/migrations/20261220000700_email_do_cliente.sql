-- E-mail do cliente (Danilo autorizou pedir em 20/12). O Pix do Mercado Pago exige o e-mail de quem paga.
-- O próprio cliente informa no primeiro pagamento online; fica no cadastro dele.
alter table public.profiles add column email text
  check (email is null or (length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
