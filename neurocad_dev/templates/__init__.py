"""Project templates shipped inside the package.

``templates/project/`` is the full ``back + front + deploy`` skeleton
(Part 2 of the spec). It is rendered into a new directory by
``neurocad-dev init <path>``.

Dotfiles are stored with the ``__dot__`` prefix so build tools cannot
strip them: ``__dot__gitignore`` -> ``.gitignore``,
``__dot__env.example`` -> ``.env.example``. The renderer restores the real
names (see `neurocad_dev.utils.template_render`).

This module is not imported by ``neurocad_dev/__init__.py`` — the package
stays free of import side effects.
"""
