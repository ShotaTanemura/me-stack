# Feedback lands as GitHub issues, never as edits to the installed stack

The stack is installed through Nix, so its files are read-only, and an agent that rewrote its own instructions would change future behavior without review. Feedback and self-feedback are filed as GitHub issues after the owner confirms them, and a later session in the checkout fixes each issue. We rejected letting `reflect` edit the checkout directly because the owner wants a reviewable record and a human gate before any self-modification.
