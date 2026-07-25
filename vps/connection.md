# Conexión al VPS

## Alias configurado (recomendado)

Se agregó un `Host` en `~/.ssh/config` (en Windows: `C:\Users\<usuario>\.ssh\config`)
de esta máquina:

```
Host hetzner-vps
    HostName 178.104.225.166
    User root
    IdentityFile ~/.ssh/wpengine_ed25519
    IdentitiesOnly yes
```

Con esto, conectarse es simplemente:

```bash
ssh hetzner-vps
```

## Nota sobre la llave SSH

La llave privada usada es `~/.ssh/wpengine_ed25519`. **Es una llave compartida con el
hosting de WP Engine del usuario** — no es una llave dedicada para este VPS. Esto es
una decisión consciente del usuario (la reutilizó porque ya la tenía configurada en el
servidor). Cosas a tener en cuenta:

- No borrar ni rotar esta llave sin verificar antes que WP Engine no la necesita.
- Si en el futuro se quiere aislar el acceso, generar una llave dedicada
  (`ssh-keygen -t ed25519 -f ~/.ssh/hetzner_vps_ed25519`) y agregarla a
  `/root/.ssh/authorized_keys` en el servidor, luego actualizar el `IdentityFile` de
  arriba.

## Si se pierde el acceso

Si esta llave deja de funcionar y no hay otra forma de entrar:

1. Entrar a la **Hetzner Cloud Console** (panel web) → seleccionar el servidor →
   "Console" (acceso VNC sin necesidad de SSH).
2. Iniciar sesión como root (contraseña enviada por correo al crear el servidor, o
   resetearla desde el panel).
3. Editar `/root/.ssh/authorized_keys` y agregar una llave pública nueva.

## Verificar que la conexión funciona

```bash
ssh hetzner-vps "echo OK"
```
