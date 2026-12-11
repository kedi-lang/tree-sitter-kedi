/**
 * @file Kedi grammar for tree-sitter
 * @author Doğukan Yiğit Polat <yigit@neurograph.net>
 * @author Mert Sırakaya <mert@kedi-lang.org>
 * @license Apache-2.0
 *
 * Kedi is a typed DSL for LLM orchestration.
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

module.exports = grammar({
  name: "kedi",

  // `template_block_stmt` continuation lines and `[name] = …` initializations
  // share a `[` prefix; disambiguation needs the `=` after the target.
  // An optional configuration else and the next member share `>`; retain
  // both parses until the directive keyword distinguishes them.
  conflicts: ($) => [
    [$.template_block_stmt], [$.task_group_arm],
    [$.profile_if_stmt], [$.capability_if_stmt],
  ],

  // IMPORTANT: this list's order must match `enum TokenType` in src/scanner.c.
  //
  // Single-backtick and triple-backtick are NOT externals: tree-sitter's
  // internal lexer handles them as literal tokens (`` ` `` and `` ``` ``)
  // and its longest-match rule selects the triple form wherever three
  // consecutive backticks appear. Doing the discrimination here instead
  // of in the scanner avoids the well-known "advances during a failed
  // external scan are not rewound" problem.
  //
  // `_fenced_newline` is like `_newline` but does NOT update the indent
  // stack; it is emitted between an opening "```" and the fenced body
  // so the body's leading indent is not mistaken for a real block
  // indent that would later trigger a spurious DEDENT.
  externals: ($) => [
    $._newline,
    $._indent,
    $._dedent,
    $._text,
    $._text_in_call,
    $._condition_text,
    $._fenced_body,
    $._fenced_newline,
    $._system_angle_segment,
  ],

  // Extras run between tokens. We include:
  //
  //   - `block_comment` (`###`-delimited multi-line). Only a line that
  //     is exactly `###` (optional indent / trailing whitespace) opens
  //     or closes the comment. A `###` that shares its line with other
  //     text (`#### Section`, `### text`, `###x`) is body content
  //     inside a comment and an ordinary `#` comment outside one, so
  //     `####` headings no longer swallow the code between them. The
  //     body alternatives match any sequence that is not a bare `###`
  //     line: non-`#`, `#`/`##` followed by non-`#`, or a `###` that
  //     is part of a longer line (`####...`, `###x`, `### word`).
  //     (A `###` after code on the same line still opens a comment:
  //     a grammar token cannot anchor to a line start.)
  //   - `line_comment` (single `#` to EOL).
  //   - `[ \t\r]` for horizontal whitespace and the CR in CRLF endings.
  //   - `\n` so tree-sitter can fill the "gap" left when the external
  //     scanner advances past blank lines during NEWLINE indent-peek.
  //     The external NEWLINE token still wins when valid_symbols asks
  //     for it (externals run before extras), so newline significance
  //     for statement termination is preserved; this only matters when
  //     the scanner has already committed advances past one or more
  //     `\n`s during exploratory peek and tree-sitter needs to skip
  //     those bytes between the emitted NEWLINE token and the next
  //     real token.
  extras: ($) => [$.block_comment, $.line_comment, /[ \t\r]/, /\n/],

  word: ($) => $.identifier,

  // Because ``test_block`` and ``eval_block`` share an identical
  // ``@<id>:<id>:`` prefix (the kw is matched as a generic
  // ``$.identifier``, not a keyword — see the rule comments), tree-sitter
  // needs to keep both parse stacks alive until the inner directive
  // (``> case:`` vs ``> data:`` / ``> metric:``) decides which one wins.
  // Supertypes group related alternatives so the resulting node types are
  // easier to consume from the Python CST→AST walker.
  supertypes: ($) => [$._stmt, $._segment, $._top_item, $._type_expr_term],

  rules: {
    // ============================================================
    // Top level
    // ============================================================
    source_file: ($) => repeat(choice($._top_item, $._newline)),

    _top_item: ($) =>
      choice(
        $.procedure_def,
        $.type_def,
        $.package_directive,
        $.evolve_directive,
        $.module_import,
        $.module_export,
        $.validation_block,
        $.agent_directive,
        $.adapter_directive,
        $.model_directive,
        $.fallback_directive,
        $.effort_directive,
        $.retries_directive,
        $.approval_directive,
        $.hooks_directive,
        $.guards_directive,
        $.history_directive,
        $.skills_directive,
        $.codemode_directive,
        $.requires_directive,
        $.budget_directive,
        $.system_directive,
        $.mcp_directive,
        $.settings_directive,
        $.artifacts_directive,
        $.profile_directive,
        $.judge_directive,
        $.capability_directive,
        $.use_directive,
        $.task_stmt,
        $.send_stmt,
        $.await_stmt,
        $.session_stmt,
        $.close_stmt,
        $.task_group_stmt,
        $.variable_init_stmt,
        $.assignment_stmt,
        $.if_stmt,
        $.else_clause,
        $.loop_stmt,
        $.map_clause,
        $.conditional_loop_stmt,
        $.variable_init_block_stmt,
        $.assignment_block_stmt,
        $.raw_invoke_stmt,
        $.show_stmt,
        $.return_stmt,
        $.return_block_stmt,
        $.python_block,
        $.backtick_line_stmt,
        $.template_block_stmt,
        $.template_line,
      ),

    package_directive: ($) =>
      seq(
        ">",
        "package",
        ":",
        field("name", $.identifier),
        ":",
        $._newline,
        field("body", $.package_body),
      ),

    package_body: ($) =>
      seq(
        $._indent,
        repeat1(
          choice(
            $.package_field,
            $.package_python_dependencies,
            $.package_kedi_dependencies,
            $.package_adapters,
            $.package_models,
            $._newline,
          ),
        ),
        $._dedent,
      ),

    package_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", alias($._package_plain_value, $.package_plain_value)),
        $._newline,
      ),

    package_python_dependencies: ($) =>
      seq(
        "python_dependencies",
        ":",
        $._newline,
        field("body", $.package_dependency_body),
      ),

    package_kedi_dependencies: ($) =>
      seq(
        "kedi_dependencies",
        ":",
        $._newline,
        field("body", $.package_dependency_body),
      ),

    package_dependency_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.package_dependency, $._newline)),
        $._dedent,
      ),

    package_dependency: ($) =>
      seq(
        field("value", alias($._package_dependency_value, $.package_dependency_value)),
        $._newline,
      ),

    // `adapters:` names the adapters a package exposes to the modules that import it.
    package_adapters: ($) =>
      seq("adapters", ":", $._newline, field("body", $.package_adapter_body)),

    package_adapter_body: ($) =>
      seq($._indent, repeat1(choice($.package_adapter, $._newline)), $._dedent),

    package_adapter: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        $._newline,
        field("body", $.package_adapter_fields),
      ),

    package_adapter_fields: ($) =>
      seq($._indent, repeat1(choice($.package_field, $._newline)), $._dedent),

    // `models:` names the model prefixes a package exposes, with a model class per framework
    // adapter, to the modules that import it.
    package_models: ($) =>
      seq("models", ":", $._newline, field("body", $.package_adapter_body)),

    _package_plain_value: ($) => token(/[^\r\n#]+/),

    _package_dependency_value: ($) => token(/[^\r\n#]+/),

    module_import: ($) =>
      choice(
        seq(
          ">",
          "import",
          ":",
          field("module", $.module_path),
          $._newline,
        ),
        seq(
          ">",
          "import",
          ":",
          field("module", $.module_path),
          ":",
          $._newline,
          field("body", $.module_import_body),
        ),
      ),

    module_path: ($) => seq($.identifier, repeat(seq("/", $.identifier))),

    module_import_body: ($) =>
      seq($._indent, repeat1(choice($.module_import_name, $._newline)), $._dedent),

    module_import_name: ($) => seq(field("name", $.identifier), $._newline),

    module_export: ($) =>
      choice(
        seq(
          ">",
          "export",
          ":",
          "*",
          $._newline,
        ),
        seq(
          ">",
          "export",
          ":",
          $._newline,
          field("body", $.module_export_body),
        ),
      ),

    module_export_body: ($) =>
      seq($._indent, repeat1(choice($.module_export_name, $._newline)), $._dedent),

    module_export_name: ($) => seq(field("name", $.identifier), $._newline),

    // ============================================================
    // Procedures
    // ============================================================
    procedure_def: ($) =>
      seq(
        "@",
        field("name", $.identifier),
        "(",
        optional(field("params", $.param_list)),
        ")",
        optional(seq("->", field("return_type", $.type_expr))),
        ":",
        $._newline,
        field("body", $.block),
      ),

    param_list: ($) => sep1($.param, ","),

    param: ($) =>
      seq(
        field("name", $.identifier),
        optional(seq(":", field("type", $.type_expr))),
        optional(seq("=", field("default", $.inline_python_expr))),
      ),

    block: ($) =>
      seq($._indent, repeat1(choice($._stmt, $._newline)), $._dedent),

    _stmt: ($) =>
      choice(
        $.procedure_def,
        $.type_def_stmt,
        $.auto_directive,
        $.optimize_directive,
        $.evolve_directive,
        $.tool_directive,
        $.agent_directive,
        $.adapter_directive,
        $.model_directive,
        $.fallback_directive,
        $.effort_directive,
        $.retries_directive,
        $.approval_directive,
        $.hooks_directive,
        $.guards_directive,
        $.history_directive,
        $.skills_directive,
        $.codemode_directive,
        $.requires_directive,
        $.budget_directive,
        $.system_directive,
        $.mcp_directive,
        $.settings_directive,
        $.artifacts_directive,
        $.profile_directive,
        $.judge_directive,
        $.use_directive,
        $.task_stmt,
        $.send_stmt,
        $.await_stmt,
        $.session_stmt,
        $.close_stmt,
        $.task_group_stmt,
        $.variable_init_stmt,
        $.assignment_stmt,
        $.if_stmt,
        $.else_clause,
        $.loop_stmt,
        $.map_clause,
        $.conditional_loop_stmt,
        $.variable_init_block_stmt,
        $.assignment_block_stmt,
        $.raw_invoke_stmt,
        $.show_stmt,
        $.return_stmt,
        $.return_block_stmt,
        $.python_block,
        $.backtick_line_stmt,
        $.template_block_stmt,
        $.template_line,
      ),

    tool_directive: ($) =>
      seq(">", "tool", ":", $._newline, field("body", $.tool_body)),

    tool_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.tool_field, $.tool_retry_on, $._newline)),
        $._dedent,
      ),

    tool_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", alias($._tool_plain_value, $.tool_plain_value)),
        $._newline,
      ),

    tool_retry_on: ($) =>
      seq("retry_on", ":", $._newline, field("body", $.tool_retry_body)),

    tool_retry_body: ($) =>
      seq($._indent, repeat1(choice($.tool_exception_name, $._newline)), $._dedent),

    tool_exception_name: ($) => seq(field("name", $.identifier), $._newline),

    _tool_plain_value: ($) => token(/[^\r\n#]+/),

    // ============================================================
    // Type definitions
    // ============================================================
    type_def: ($) =>
      seq(
        "~",
        field("name", $.identifier),
        "(",
        optional(field("fields", $.type_field_list)),
        ")",
        $._newline,
      ),

    type_def_stmt: ($) => $.type_def,

    type_field_list: ($) => sep1($.type_field, ","),

    type_field: ($) =>
      seq(
        field("name", $.identifier),
        optional(seq(":", field("type", $.type_expr))),
        optional(seq("=", field("default", $.inline_python_expr))),
      ),

    // ============================================================
    // Type expressions
    //
    // Grammar order: type_python (backtick escape hatch) > type_union >
    // type_apply / type_ref. Left-associative `|` for unions.
    // ============================================================
    type_expr: ($) => choice($.type_python, $._type_expr_term),

    _type_expr_term: ($) => choice($.type_union, $.type_apply, $.type_ref),

    type_arg: ($) =>
      choice($.type_python, $.type_string, $.type_number, $.type_ellipsis, $._type_expr_term),

    type_union: ($) =>
      prec.left(
        1,
        seq(field("left", $._type_expr_term), "|", field("right", $._type_expr_term)),
      ),

    type_apply: ($) =>
      seq(
        field("name", $.identifier),
        "[",
        field("args", sep1($.type_arg, ",")),
        "]",
      ),

    type_ref: ($) => field("name", $.identifier),

    type_python: ($) => seq("`", field("code", $.python_inline_body), "`"),

    type_string: (_$) => token(choice(/"([^"\\\n]|\\.)*"/, /'([^'\\\n]|\\.)*'/)),

    // Literal and Annotated arguments: 1, -1, 1.5, 2e3; `...` as in tuple[int, ...].
    // Reject leading zeros ('01', '007'): kedi's literal_eval raises
    // SyntaxError on them, so the grammar must not accept them either
    // (Literal[01] was parseable here while kedi rejected it).
    type_number: (_$) =>
      token(
        seq(
          optional("-"),
          /(0|[1-9]\d*)(\.\d*)?([eE][+-]?\d+)?|\.\d+([eE][+-]?\d+)?/,
        ),
      ),

    type_ellipsis: (_$) => "...",

    // ============================================================
    // Variable initialization, assignment & return
    // ============================================================
    // `[a] = hello` after a `>>` block could also read as a continuation line with a plain `=`
    // (#340); the initialization wins.
    variable_init_stmt: ($) =>
      prec.dynamic(
        1,
        seq(
          $.binding_target,
          "=",
          field("rhs", choice($.inline_python_expr, $.template_expr)),
          $._newline,
        ),
      ),

    assignment_stmt: ($) =>
      prec(
        3,
        seq(
          "[",
          field("name", $.identifier),
          "]",
          ":=",
          field("rhs", choice($.inline_python_expr, $.template_expr)),
          $._newline,
        ),
      ),

    raw_invoke_stmt: ($) =>
      seq(
        field("target", $.binding_target),
        "<<",
        field("prompt", $.template_prompt_expr),
        $._newline,
      ),

    // `[x] << ...` is a raw invoke, never an output capture followed by a
    // `<<reference>>`.
    binding_target: ($) =>
      prec(
        1,
        seq(
          "[",
          field("name", $.identifier),
          optional(choice(seq(":", field("type", $.type_expr)), $._tool_sources)),
          "]",
        ),
      ),

    // `[weather @get_weather]`, `[answer @get_weather | @get_time]`: the capture is filled by
    // the result of the tool the model calls (#172). `@` is attached to the name.
    _tool_sources: ($) =>
      seq(field("tool", $.tool_reference), repeat(seq("|", field("tool", $.tool_reference)))),

    tool_reference: (_) => token(/@[A-Za-z_][A-Za-z0-9_]*/),

    show_stmt: ($) =>
      seq(
        ">", "show", ":",
        field("value", choice($.inline_python_expr, $.template_expr)),
        $._newline,
      ),

    return_stmt: ($) =>
      seq(
        "=",
        field("value", choice($.inline_python_expr, $.template_expr)),
        $._newline,
      ),

    backtick_line_stmt: ($) => seq($.inline_python_expr, $._newline),

    // ============================================================
    // Deterministic control flow
    // ============================================================
    if_stmt: ($) =>
      choice(
        prec(
          2,
          seq(
            ">",
            "if",
            ":",
            field("condition", $.inline_python_expr),
            ":",
            $._newline,
            field("consequence", $.block),
          ),
        ),
        seq(
          ">",
          "if",
          ":",
          field("condition", $.condition_template_expr),
          $._newline,
          field("consequence", $.block),
        ),
      ),

    else_clause: ($) =>
      seq(">", "else", ":", $._newline, field("body", $.block)),

    loop_stmt: ($) =>
      seq(
        ">",
        "loop",
        "[",
        field("binder", $.identifier),
        "]",
        ":",
        field("iterable", $.inline_python_expr),
        ":",
        $._newline,
        field("body", $.block),
      ),

    task_stmt: ($) =>
      seq(
        ">", "task", "[", field("binder", $.identifier), "]", ":",
        field("subagent", $.identifier), ":", $._newline,
        field("body", $.task_body),
      ),

    task_body: ($) =>
      seq(
        $._indent,
        field("template", $.template_block_stmt),
        repeat(choice(field("extra_template", $.template_block_stmt), $.template_blank_line)),
        $._dedent,
      ),

    await_stmt: ($) =>
      seq(
        ">", "await",
        optional(seq("[", field("binder", $.identifier), "]")),
        ":", field("handle", $.identifier), $._newline,
      ),

    // A realtime or text session (kedi-lang/kedi#248): `> send` and `> interrupt` give it
    // input, `> loop` reads its events, and `> close` ends it and binds its result.
    session_stmt: ($) =>
      seq(
        ">", "session", "[", field("binder", $.identifier), "]", ":",
        field("profile", $.identifier), ":", $._newline,
        field("body", $.task_body),
      ),

    close_stmt: ($) =>
      seq(
        ">", "close",
        optional(seq("[", field("binder", $.identifier), "]")),
        ":", field("handle", $.identifier), $._newline,
      ),

    send_stmt: ($) =>
      seq(
        ">", field("operation", choice("send", "interrupt")), ":",
        field("handle", $.identifier), ":", $._newline,
        field("body", $.task_body),
      ),

    map_clause: ($) =>
      seq(">", "map", ":", $._newline, field("body", $.block)),

    task_group_stmt: ($) =>
      seq(">", "task_group", ":", $._newline, field("body", $.task_group_body)),

    task_group_body: ($) =>
      seq($._indent, repeat1(choice($.task_group_arm, $._newline)), $._dedent),

    task_group_arm: ($) =>
      seq(field("wait", $.await_stmt), optional(field("process", $.process_clause))),

    process_clause: ($) =>
      seq(">", "process", ":", $._newline, field("body", $.block)),

    conditional_loop_stmt: ($) =>
      choice(
        prec(
          2,
          seq(
            ">",
            "loop",
            ":",
            field("condition", $.inline_python_expr),
            ":",
            $._newline,
            field("body", $.block),
          ),
        ),
        seq(
          ">",
          "loop",
          ":",
          field("condition", $.condition_template_expr),
          $._newline,
          field("body", $.block),
        ),
      ),

    // ============================================================
    // Fenced Python blocks
    //
    // A fenced block opens and closes with a line whose stripped content
    // is exactly "```". The body content (between the two fences) is
    // captured as a single `python_code` token by the external scanner
    // (`_fenced_body`), including embedded specials (`<`, `>`, `[`, `]`,
    // `=`, `~`, `@`, single backticks, etc.) and newlines.
    //
    // The opening "```" is followed by a `_newline` token which lets the
    // scanner enter fenced-body mode. The body absorbs everything up to
    // (but not including) the closing "```" line, which the grammar
    // matches as another literal "```" token. The trailing `_newline`
    // after the close fence triggers indent-stack tracking on the next
    // statement line.
    //
    // Common-indent dedenting of body content is handled by the CST→AST
    // walker, NOT by the scanner — the raw bytes are preserved
    // here so editors can inject a Python parser into `python_code`.
    // ============================================================
    python_block: ($) =>
      seq("```", $._fenced_newline, field("code", $.python_code), "```", $._newline),

    variable_init_block_stmt: ($) =>
      seq(
        $.binding_target,
        "=",
        "```",
        $._fenced_newline,
        field("code", $.python_code),
        "```",
        $._newline,
      ),

    assignment_block_stmt: ($) =>
      prec(
        3,
        seq(
          "[",
          field("name", $.identifier),
          "]",
          ":=",
          "```",
          $._fenced_newline,
          field("code", $.python_code),
          "```",
          $._newline,
        ),
      ),

    return_block_stmt: ($) =>
      seq(
        "=",
        "```",
        $._fenced_newline,
        field("code", $.python_code),
        "```",
        $._newline,
      ),

    python_code: ($) => $._fenced_body,

    // ============================================================
    // Template lines and segments
    // ============================================================
    // `>>` opens a template block. Continuation rows at the same indent
    // (no leading `>>`) are part of that block until a non-template
    // statement or a new `>>` line. Bare template_line outside a block
    // is invalid at procedure/top level and inside `> optimize:`.
    // Only `> auto:` accepts bare rows as its code-generation specification.
    template_block_stmt: ($) =>
      seq(
        ">>",
        field("head", $.template_prompt_expr),
        $._newline,
        repeat(
          seq(
            repeat($.template_blank_line),
            field("continuation", alias($._continuation_prompt_expr, $.template_prompt_expr)),
            $._newline,
          ),
        ),
      ),

    // A physical blank row within a `>>` block remains part of the prompt.
    // Keeping it named lets the AST layer preserve `A\n\nB` exactly while
    // still distinguishing it from statement indentation and comments.
    template_blank_line: ($) => $._newline,

    // A bare template line starts a line, where `=`, `~` and `@` start a statement.
    template_line: ($) => seq(alias($._line_template_expr, $.template_expr), $._newline),

    // In an initialization, assignment, or return a sole `python` expression remains a
    // native value. Bare expressions therefore enter a regular template
    // expression only alongside another segment. `>>` and `<<` have an
    // unambiguous prompt introducer and use template_prompt_expr instead.
    template_expr: ($) =>
      choice(
        repeat1(choice($._template_text_segment, $.plain_mark)),
        seq(
          repeat1(choice($._template_text_segment, $.plain_mark)),
          $.inline_python_expr,
          repeat(choice($._segment, $.plain_mark)),
        ),
        seq($.inline_python_expr, repeat1(choice($._segment, $.plain_mark))),
      ),

    _line_template_expr: ($) =>
      choice(
        seq($._template_text_segment, repeat(choice($._template_text_segment, $.plain_mark))),
        seq(
          $._template_text_segment,
          repeat(choice($._template_text_segment, $.plain_mark)),
          $.inline_python_expr,
          repeat(choice($._segment, $.plain_mark)),
        ),
        seq($.inline_python_expr, repeat1(choice($._segment, $.plain_mark))),
      ),

    _template_text_segment: ($) =>
      choice(
        $.reference_segment,
        $.input_segment,
        $.call_segment,
        $.python_expr_segment,
        $.output_segment,
        $.text_segment,
      ),

    // After `>>` or `<<` the text cannot start a statement, so `=`, `~` and `@` are plain text
    // there too (#340). At a line start (a continuation or a bare template line) they start a
    // return, a type or a procedure, so a plain one comes after the first segment.
    template_prompt_expr: ($) => repeat1(choice($._segment, $.plain_mark)),

    _continuation_prompt_expr: ($) => seq($._segment, repeat(choice($._segment, $.plain_mark))),

    // `=`, `~` or `@` where the text scanner stops for a statement start that is not one, and
    // `=>` there (#340): the scanner reads the other arrows and comparisons as text itself.
    plain_mark: (_) => choice("=", "~", "@", "=>"),

    // Claim conditions share Kedi's native template vocabulary, except
    // bare inline Python. Dynamic Python values must use `<`expr`>` so
    // their position in the rendered claim is explicit. Output segments
    // remain parseable here so the AST layer can report the precise
    // K-CONDITION-OUTPUT diagnostic instead of a generic ERROR.
    condition_template_expr: ($) => repeat1(choice($._condition_segment, $.plain_mark)),

    _condition_segment: ($) =>
      choice(
        $.reference_segment,
        $.input_segment,
        $.call_segment,
        $.python_expr_segment,
        $.output_segment,
        $.condition_text_segment,
      ),

    condition_text_segment: ($) => $._condition_text,

    _segment: ($) =>
      choice(
        $.reference_segment,
        $.input_segment,
        $.call_segment,
        $.python_expr_segment,
        $.inline_python_expr,
        $.output_segment,
        $.text_segment,
      ),

    text_segment: ($) => $._text,

    input_segment: ($) => seq("<", field("name", $.identifier), ">"),

    call_segment: ($) =>
      seq(
        "<",
        field("name", $.identifier),
        "(",
        optional(field("args", $.call_arg_list)),
        ")",
        ">",
      ),

    // `<<name>>` and `<<proc(...)>>` pass a value by reference: the prompt
    // text gets the value's ID and the value is attached to the model
    // context. Only model prompts (template lines, invokes, claims) accept
    // references. The other template positions parse them too, so the AST
    // layer can report a precise context error instead of a generic ERROR.
    reference_segment: ($) =>
      seq(
        "<<",
        choice(field("name", $.identifier), field("call", $.reference_call)),
        ">>",
      ),

    reference_call: ($) =>
      seq(
        field("name", $.identifier),
        "(",
        optional(field("args", $.call_arg_list)),
        ")",
      ),

    call_arg_list: ($) => sep1($.call_arg, ","),

    // Call arguments are either a single pure `python_expr` (passed as a
    // native Python value) or a "mini template" (rendered to a string at
    // call time). The mini-template form lets users embed `<inputs>` and
    // `[outputs]` and arbitrary text inside an argument — this matches
    // the legacy parser, which calls `parse_segments` on each comma-
    // separated argument and supports the full segment vocabulary.
    call_arg: ($) => choice($.inline_python_expr, $.template_arg),

    template_arg: ($) =>
      repeat1(
        choice(
          $.reference_segment,
          $.input_segment,
          $.output_segment,
          $.call_segment,
          $.python_expr_segment,
          $.text_in_call_segment,
          $.plain_mark,
        ),
      ),

    text_in_call_segment: ($) => $._text_in_call,

    output_segment: ($) =>
      seq(
        "[",
        field("name", $.identifier),
        optional(choice(seq(":", field("type", $.type_expr)), $._tool_sources)),
        "]",
      ),

    python_expr_segment: ($) => seq("<", $.inline_python_expr, ">"),

    // ============================================================
    // Directives inside procedure bodies
    //
    //   > auto:
    //     <indented free-text spec for an AI-generated procedure>
    //
    //   > optimize: <name>:
    //     >> <template block for prompt optimisation>
    //
    // The `auto` body is a sequence of plain text lines (the prompt
    // text). The `optimize` body is one explicit template block;
    // the GEPA optimizer can rewrite that span's prompt.
    // ============================================================
    auto_directive: ($) =>
      seq(
        ">",
        "auto",
        ":",
        $._newline,
        field("body", $.auto_body),
      ),

    auto_body: ($) =>
      seq($._indent, repeat1(choice($.template_line, $._newline)), $._dedent),

    optimize_directive: ($) =>
      seq(
        ">",
        "optimize",
        ":",
        field("name", $.identifier),
        ":",
        $._newline,
        field("body", $.optimize_body),
      ),

    optimize_body: ($) =>
      seq(
        $._indent,
        repeat($._newline),
        $.template_block_stmt,
        repeat($._newline),
        $._dedent,
      ),

    // `> evolve: name:` names a scope-transparent region whose body a validated form can
    // replace at run time. The body is an ordinary statement block.
    evolve_directive: ($) =>
      seq(
        ">",
        "evolve",
        ":",
        field("name", $.identifier),
        ":",
        $._newline,
        field("body", $.block),
      ),

    // ============================================================
    // Agent profile directives
    //
    //   > model: haiku
    //   > model: `models['light']`
    //   > effort: low
    //   > instructions: You are concise.
    //   > instructions:
    //     You are concise.
    //     Prefer answers for <audience>.
    //   > profile: profile_name:
    //     > model: opus
    //     > instructions: You are concise.
    //   > use: profile_name
    // ============================================================
    model_directive: ($) =>
      seq(
        ">",
        "model",
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._model_plain_value, $.model_plain_value))),
        $._newline,
      ),

    _model_plain_value: ($) => token(/[^\r\n`#]+/),

    fallback_directive: ($) =>
      choice(
        seq(">", "fallback", ":", field("value", choice($.inline_python_expr, $.directive_value)), $._newline),
        seq(">", "fallback", ":", $._newline, field("body", $.fallback_body)),
      ),

    fallback_body: ($) =>
      seq($._indent, repeat1(choice($.fallback_entry, $._newline)), $._dedent),

    fallback_entry: ($) =>
      seq(field("value", choice($.inline_python_expr, $.directive_value)), $._newline),

    directive_value: (_) => token(/[^ \t\r\n`#][^\n`#]*/),

    agent_directive: ($) =>
      choice(
        seq(
          ">",
          "agent",
          ":",
          optional(/[ \t]+/),
          field("value", choice($.inline_python_expr, alias($._adapter_plain_value, $.adapter_plain_value))),
          ":",
          $._newline,
          field("body", $.agent_body),
        ),
        seq(
          ">",
          "agent",
          ":",
          optional(/[ \t]+/),
          field("value", choice($.inline_python_expr, alias($._adapter_plain_value, $.adapter_plain_value))),
          $._newline,
        ),
        seq(
          ">",
          "agent",
          ":",
          $._newline,
          field("body", $.agent_body),
        ),
      ),

    agent_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.agent_field, $.agent_section, $._newline)),
        $._dedent,
      ),

    agent_section: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        $._newline,
        field("body", $.agent_section_body),
      ),

    agent_section_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.agent_field, $._newline)),
        $._dedent,
      ),

    agent_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._agent_command_plain_value, $.agent_command_plain_value))),
        $._newline,
      ),

    adapter_directive: ($) =>
      seq(
        ">",
        "adapter",
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._adapter_plain_value, $.adapter_plain_value))),
        $._newline,
      ),

    _adapter_plain_value: ($) => token(/[^\r\n`:#]+/),

    _agent_command_plain_value: ($) => token(/[^\r\n`#]+/),

    effort_directive: ($) =>
      seq(
        ">",
        "effort",
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._effort_plain_value, $.effort_plain_value))),
        $._newline,
      ),

    _effort_plain_value: ($) => token(/[^\r\n`#]+/),

    approval_directive: ($) =>
      seq(
        ">",
        "approval",
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._approval_plain_value, $.approval_plain_value))),
        $._newline,
      ),

    _approval_plain_value: ($) => token(/[^\r\n`#]+/),

    hooks_directive: ($) =>
      choice(
        seq(
          ">",
          "hooks",
          ":",
          optional(/[ \t]+/),
          field("value", choice($.inline_python_expr, alias($._hooks_plain_value, $.hooks_plain_value))),
          $._newline,
        ),
        seq(">", "hooks", ":", $._newline, field("body", $.hooks_body)),
      ),

    _hooks_plain_value: ($) => token(/[^\r\n`#]+/),

    hooks_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.hooks_field, $._newline)),
        $._dedent,
      ),

    hooks_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", $.inline_python_expr),
        $._newline,
      ),

    history_directive: ($) =>
      choice(
        seq(
          ">",
          "history",
          ":",
          optional(/[ \t]+/),
          field("value", choice($.inline_python_expr, alias($._history_plain_value, $.history_plain_value))),
          $._newline,
        ),
        seq(">", "history", ":", $._newline, field("body", $.history_body)),
      ),

    _history_plain_value: ($) => token(/[^\r\n`#]+/),

    history_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.history_field, $._newline)),
        $._dedent,
      ),

    history_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._settings_plain_value, $.settings_plain_value))),
        $._newline,
      ),

    skills_directive: ($) =>
      choice(
        seq(
          ">",
          "skills",
          ":",
          optional(/[ \t]+/),
          field("value", choice($.inline_python_expr, alias($._skills_plain_value, $.skills_plain_value))),
          $._newline,
        ),
        seq(">", "skills", ":", $._newline, field("body", $.skills_body)),
      ),

    _skills_plain_value: ($) => token(/[^\r\n`#]+/),

    skills_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.skills_field, $._newline)),
        $._dedent,
      ),

    skills_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._settings_plain_value, $.settings_plain_value))),
        $._newline,
      ),

    codemode_directive: ($) =>
      choice(
        seq(
          ">",
          "codemode",
          ":",
          optional(/[ \t]+/),
          field("value", choice($.inline_python_expr, alias($._codemode_plain_value, $.codemode_plain_value))),
          $._newline,
        ),
        seq(">", "codemode", ":", $._newline, field("body", $.codemode_body)),
      ),

    _codemode_plain_value: ($) => token(/[^\r\n`#]+/),

    codemode_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.codemode_preload_tools_field, $.codemode_field, $._newline)),
        $._dedent,
      ),

    codemode_preload_tools_field: ($) =>
      choice(
        seq(
          field("name", alias("preload_tools", $.identifier)),
          ":",
          optional(/[ \t]+/),
          field(
            "value",
            choice(
              $.inline_python_expr,
              alias($._settings_plain_value, $.settings_plain_value),
            ),
          ),
          $._newline,
        ),
        seq(
          field("name", alias("preload_tools", $.identifier)),
          ":",
          $._newline,
          field("body", $.codemode_preload_tools_body),
        ),
      ),

    codemode_preload_tools_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.codemode_preload_tool_name, $._newline)),
        $._dedent,
      ),

    codemode_preload_tool_name: ($) =>
      seq(
        field(
          "value",
          alias(token(/[^\s#]+/), $.codemode_tool_name),
        ),
        $._newline,
      ),

    codemode_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._settings_plain_value, $.settings_plain_value))),
        $._newline,
      ),

    requires_directive: ($) =>
      choice(
        seq(">", "requires", ":", field("name", $.identifier), $._newline),
        seq(">", "requires", ":", $._newline, field("body", $.requires_body)),
      ),

    requires_body: ($) =>
      seq($._indent, repeat1(choice($.requirement_name, $._newline)), $._dedent),

    requirement_name: ($) => seq(field("name", $.identifier), $._newline),

    budget_directive: ($) =>
      seq(">", "budget", ":", $._newline, field("body", $.budget_body)),

    budget_body: ($) =>
      seq($._indent, repeat1(choice($.budget_field, $._newline)), $._dedent),

    budget_field: ($) =>
      seq(field("name", $.identifier), ":", optional(/[ \t]+/), field("value", $.budget_integer), $._newline),

    budget_integer: ($) => /[0-9]+/,

    system_directive: ($) =>
      choice(
        seq(
          ">",
          "instructions",
          ":",
          optional(/[ \t]+/),
          field("head", $.system_expr),
          $._newline,
        ),
        seq(
          ">",
          "instructions",
          ":",
          $._newline,
          field("body", $.system_body),
        ),
      ),

    system_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.system_line, $._newline)),
        $._dedent,
      ),

    system_line: ($) => seq(field("line", $.system_expr), $._newline),

    // An instruction line never starts a statement, so `=`, `~` and `@` are plain anywhere (#340).
    system_expr: ($) => repeat1(choice($._system_segment, $.plain_mark)),

    _system_segment: ($) => choice($.system_angle_segment, $.text_segment),

    system_angle_segment: ($) => $._system_angle_segment,

    mcp_directive: ($) =>
      seq(">", "mcp", ":", $._newline, field("body", $.mcp_body)),

    mcp_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.mcp_field, $._newline)),
        $._dedent,
      ),

    mcp_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._mcp_plain_value, $.mcp_plain_value))),
        $._newline,
      ),

    _mcp_plain_value: ($) => token(/[^\r\n`#]+/),

    settings_directive: ($) =>
      seq(">", "settings", ":", $._newline, field("body", $.settings_body)),

    settings_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.settings_field, $._newline)),
        $._dedent,
      ),

    settings_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._settings_plain_value, $.settings_plain_value))),
        $._newline,
      ),

    _settings_plain_value: ($) => token(/[^\r\n`#]+/),

    artifacts_directive: ($) =>
      seq(">", "artifacts", ":", $._newline, field("body", $.artifacts_body)),

    artifacts_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.artifacts_field, $._newline)),
        $._dedent,
      ),

    artifacts_field: ($) =>
      seq(
        field("name", $.identifier),
        ":",
        optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._artifacts_plain_value, $.artifacts_plain_value))),
        $._newline,
      ),

    _artifacts_plain_value: ($) => token(/[^\r\n`#]+/),

    profile_directive: ($) =>
      seq(
        ">",
        "profile",
        ":",
        field("name", $.identifier),
        ":",
        $._newline,
        field("body", $.profile_body),
      ),

    profile_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.profile_if_stmt, $.agent_directive, $.adapter_directive, $.model_directive, $.fallback_directive, $.effort_directive, $.retries_directive, $.approval_directive, $.hooks_directive, $.guards_directive, $.history_directive, $.skills_directive, $.codemode_directive, $.requires_directive, $.budget_directive, $.system_directive, $.mcp_directive, $.settings_directive, $.artifacts_directive, $.output_directive, $.subagent_directive, $.max_agents_directive, $.workflow_directive, $.use_directive, $._newline)),
        $._dedent,
      ),

    // A judge (kedi-lang/kedi#239): one typed model request that rates a subject.
    //
    //   > judge: faithfulness(source: str):
    //       > model: typesafe/jev-latest
    //       > question: How faithfully does the subject summarize <source>?
    //       > verdict: Rubric:
    //           Unfaithful: it contradicts the source.
    //           Fully faithful: every claim is supported.
    //       > threshold: Fully faithful
    judge_directive: ($) =>
      seq(
        ">", "judge", ":", field("name", $.identifier),
        optional(seq("(", optional(field("params", $.param_list)), ")")),
        ":", $._newline,
        field("body", $.judge_body),
      ),

    judge_body: ($) =>
      seq(
        $._indent,
        repeat1(choice(
          $.adapter_directive, $.model_directive, $.effort_directive, $.settings_directive,
          $.question_directive, $.verdict_directive, $.threshold_directive, $._newline,
        )),
        $._dedent,
      ),

    // The question the verdict answers: template text, like `> instructions:`.
    question_directive: ($) =>
      choice(
        seq(">", "question", ":", optional(/[ \t]+/), field("head", $.system_expr), $._newline),
        seq(">", "question", ":", $._newline, field("body", $.system_body)),
      ),

    // `> verdict: bool`, a type, or a rubric whose levels follow, worst first.
    verdict_directive: ($) =>
      choice(
        seq(">", "verdict", ":", field("type", $.type_expr), $._newline),
        seq(
          ">", "verdict", ":", field("scale", $.identifier), ":", $._newline,
          field("body", $.verdict_levels),
        ),
      ),

    verdict_levels: ($) =>
      seq($._indent, repeat1(choice($.verdict_level, $._newline)), $._dedent),

    // `Name: description`; the name ends at the first colon.
    verdict_level: ($) =>
      seq(
        field("name", $.verdict_level_name),
        optional(seq(":", optional(/[ \t]+/), field("description", $.system_expr))),
        $._newline,
      ),

    verdict_level_name: (_) => token(/[^ \t\r\n:#`<>\[\]][^\r\n:#`<>\[\]]*/),

    threshold_directive: ($) =>
      seq(
        ">", "threshold", ":", optional(/[ \t]+/),
        field("value", choice($.inline_python_expr, alias($._threshold_plain_value, $.threshold_plain_value))),
        $._newline,
      ),

    _threshold_plain_value: (_) => token(/[^\r\n`#]+/),

    // Judges that guard a boundary, keyed by hook event; they run after its hooks.
    guards_directive: ($) =>
      seq(">", "guards", ":", $._newline, field("body", $.guards_body)),

    guards_body: ($) =>
      seq($._indent, repeat1(choice($.guards_field, $._newline)), $._dedent),

    guards_field: ($) =>
      seq(
        field("name", $.identifier), ":", optional(/[ \t]+/),
        field("value", $.identifier), $._newline,
      ),

    capability_directive: ($) =>
      seq(
        ">", "capability", ":", field("name", $.identifier), ":", $._newline,
        field("body", $.capability_body),
      ),

    capability_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.capability_if_stmt, $.agent_directive, $.adapter_directive, $.model_directive, $.fallback_directive, $.effort_directive, $.retries_directive, $.approval_directive, $.hooks_directive, $.guards_directive, $.history_directive, $.skills_directive, $.codemode_directive, $.requires_directive, $.budget_directive, $.system_directive, $.mcp_directive, $.settings_directive, $.artifacts_directive, $.output_directive, $.subagent_directive, $.max_agents_directive, $.workflow_directive, $.use_directive, $.defer_directive, $._newline)),
        $._dedent,
      ),

    profile_if_stmt: ($) =>
      seq(
        ">", "if", ":", field("condition", $.inline_python_expr), ":", $._newline,
        field("consequence", $.profile_body),
        optional(seq(">", "else", ":", $._newline, field("alternative", $.profile_body))),
      ),

    capability_if_stmt: ($) =>
      seq(
        ">", "if", ":", field("condition", $.inline_python_expr), ":", $._newline,
        field("consequence", $.capability_body),
        optional(seq(">", "else", ":", $._newline, field("alternative", $.capability_body))),
      ),

    defer_directive: ($) =>
      seq(
        ">", "defer", ":",
        field("value", choice($.inline_python_expr, "true", "false")), $._newline,
      ),

    output_directive: ($) =>
      seq(">", "output", ":", field("type", $.type_expr), $._newline),

    subagent_directive: ($) =>
      seq(">", "subagent", ":", field("name", $.identifier), $._newline),

    max_agents_directive: ($) =>
      seq(">", "max_agents", ":", field("value", $.positive_integer), $._newline),

    // `> retries: n`: how many times a call's invalid answer is sent back with the validation
    // error and asked again (#172). Zero, the default, sends nothing again.
    retries_directive: ($) =>
      seq(">", "retries", ":", field("value", $.non_negative_integer), $._newline),

    workflow_directive: ($) =>
      choice(
        seq(">", "workflow", ":", field("value", $.identifier), $._newline),
        seq(">", "workflow", ":", $._newline, field("body", $.workflow_body)),
      ),

    workflow_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.workflow_mode_directive, $.workflow_tools_directive, $._newline)),
        $._dedent,
      ),

    workflow_mode_directive: ($) =>
      seq(">", "mode", ":", field("value", $.identifier), $._newline),

    workflow_tools_directive: ($) =>
      choice(
        seq(">", "tools", ":", field("name", $.identifier), $._newline),
        seq(">", "tools", ":", $._newline, field("body", $.workflow_tools_body)),
      ),

    workflow_tools_body: ($) =>
      seq($._indent, repeat1(choice($.workflow_tool_name, $._newline)), $._dedent),

    workflow_tool_name: ($) => seq(field("name", $.identifier), $._newline),

    positive_integer: (_) => /[1-9][0-9]*/,
    non_negative_integer: (_) => /0|[1-9][0-9]*/,

    use_directive: ($) =>
      choice(
        seq(">", "use", ":", field("name", $.identifier), $._newline),
        seq(">", "use", ":", "`", field("name", $.identifier), "`", $._newline),
        seq(">", "use", ":", $._newline, field("body", $.use_directive_body)),
      ),

    use_directive_body: ($) =>
      seq(
        $._indent,
        repeat1(choice($.use_tool_name, $.use_tool_backtick, $._newline)),
        $._dedent,
      ),

    use_tool_name: ($) => seq(field("name", $.identifier), $._newline),

    use_tool_backtick: ($) =>
      seq("`", field("name", $.identifier), "`", $._newline),

    // ============================================================
    // Validation blocks
    //
    //   @test: <procedure_name>:
    //     > case: <name>:
    //       <case body — backtick line or fenced Python block>
    //
    //   @eval: <procedure_name>:
    //     > data: <name>:
    //       = ``` ... ```
    //     > test_data: <name>:
    //       = ``` ... ```
    //     > metric: <name>(<dataset_name>):
    //       = ``` ... ```
    // ============================================================
    // Validation blocks open with `@<kw>:` where <kw> is the literal
    // identifier ``test`` or ``eval``. We deliberately match these via
    // the generic ``$.identifier`` rule (not via string literals) so
    // they do NOT collide with tree-sitter's keyword extraction —
    // otherwise a user procedure named ``test`` (``@test(...)``) gets
    // steered into the validation arm and fails to parse.
    //
    // The body alternatives ``test_case`` / ``eval_data`` /
    // ``eval_test_data`` / ``eval_metric`` are deliberately ALL
    // accepted by the unified ``validation_body`` rule; the CST→AST
    // walker discriminates ``test`` vs ``eval`` from the kw text and
    // rejects mismatched body content with a structured diagnostic
    // (e.g. "Unknown directive in @eval body" when ``> case:`` shows
    // up under ``@eval:``).
    validation_block: ($) =>
      seq(
        "@",
        field("kw", alias($.identifier, $.validation_keyword)),
        ":",
        field("procedure", $.identifier),
        ":",
        $._newline,
        field("body", $.validation_body),
      ),

    validation_body: ($) =>
      seq(
        $._indent,
        repeat1(
          choice($.test_case, $.eval_data, $.eval_test_data, $.eval_metric, $._newline),
        ),
        $._dedent,
      ),

    test_case: ($) =>
      seq(
        ">",
        "case",
        ":",
        field("name", $.identifier),
        ":",
        $._newline,
        field("code", $.test_case_body),
      ),

    test_case_body: ($) =>
      seq(
        $._indent,
        choice($.backtick_line_stmt, $.python_block),
        $._dedent,
      ),

    eval_data: ($) =>
      seq(
        ">",
        "data",
        ":",
        field("name", $.identifier),
        ":",
        $._newline,
        field("body", $.eval_entry_body),
      ),

    eval_test_data: ($) =>
      seq(
        ">",
        "test_data",
        ":",
        field("name", $.identifier),
        ":",
        $._newline,
        field("body", $.eval_entry_body),
      ),

    eval_metric: ($) =>
      seq(
        ">",
        "metric",
        ":",
        field("name", $.identifier),
        optional(seq("(", field("dataset", $.identifier), ")")),
        ":",
        $._newline,
        field("body", $.eval_entry_body),
      ),

    // Blank lines after the return arrive as extra newlines before the dedent.
    eval_entry_body: ($) =>
      seq(
        $._indent,
        choice($.return_stmt, $.return_block_stmt),
        repeat($._newline),
        $._dedent,
      ),

    // ============================================================
    // Lexical
    // ============================================================
    inline_python_expr: ($) => seq("`", field("code", $.python_inline_body), "`"),

    // Body of a backtick-delimited expression. Stops at the first
    // unescaped backtick. Backslash escapes (e.g. `\\\``) are consumed as
    // pairs. Must be non-empty to disambiguate from the empty `` `` token.
    python_inline_body: ($) => token.immediate(/([^`\\]|\\.)+/),

    identifier: ($) => /[A-Za-z_][A-Za-z0-9_]*/,

    line_comment: ($) => token(seq("#", /[^\r\n]*/)),

    block_comment: ($) =>
      token(
        seq(
          "###",
          /[ \t\r]*/,
          "\n",
          repeat(
            choice(
              /[^#]/,
              /#[^#]/,
              /##[^#]/,
              /####[^#\n]*/,
              /###[^#\n \t\r]/,
              /###[ \t\r]+[^ \t\r\n]/,
            ),
          ),
          "###",
          /[ \t\r]*/,
          optional("\n"),
        ),
      ),
  },
});

function sep1(rule, sep) {
  return seq(rule, repeat(seq(sep, rule)));
}
