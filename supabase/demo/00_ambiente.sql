-- Este banco é de demonstração: o workflow "Demonstração" pode recarregar (e apagar) ele de novo.
update app.environment set kind = 'demonstracao', changed_at = now();
