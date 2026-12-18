# Fluxo de branches

- Antes de começar uma alteração no Filão, atualize as referências do remoto e crie uma branch nova a partir de `origin/main`.
- Faça as alterações e os commits na branch de trabalho.
- Quando for integrar, atualize a `main` local com `git pull --ff-only origin main` antes do merge. Se a atualização falhar ou houver conflito, preserve as duas versões e resolva a divergência antes de prosseguir.
