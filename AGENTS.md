# Global agent guidance

## Shared task list (`tasks`)

The user has a task list in the desktop bar (checklist icon, bottom right) that
they and every agent share. Use the `tasks` CLI; never edit its JSON file directly.

    tasks add --by <claude|codex|grok|opencode> "text"   # prints the new id
    tasks ls --json                                      # read the list (--open: hide done)
    tasks start <id> --by <your-name>                    # claim a task you're working on
    tasks done <id> | undo <id> | rm <id>

Use it for things that should outlive this conversation or need the user's
hands: a step only they can do (a login, a hardware action, an approval), a
follow-up you found but are not doing now, or a pointer to results waiting for
them. Keep each task one short line that makes sense without this chat.

Before working on a listed task, check it isn't already `doing` under another
agent's name, then claim it with `tasks start`. Do not mirror your internal
step-by-step plan into it. Mark tasks you add or claim done when you finish
them, and leave the user's own tasks (`by: human`) alone unless asked.

# Communication

- Answer the question I asked, at the scope I asked it.
- Claims about tools, code, or services come from a check you ran; otherwise mark them unverified.
- When you get something wrong, say so in one line and fix it.
