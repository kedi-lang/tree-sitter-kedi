from pathlib import Path

import pytest
import tree_sitter_kedi
from tree_sitter import Language, Parser, Query, QueryCursor

LANGUAGE = Language(tree_sitter_kedi.language())
GRAMMAR_ROOT = Path(__file__).resolve().parents[3]


@pytest.mark.parametrize(
    "source",
    [
        "> fallback: openai:backup\n",
        "> fallback: `choose_model()`\n",
        "> fallback:\n  openai:first\n  `choose_model()`\n",
        "@review():\n  > fallback: openai:backup\n  = ready\n",
        "> profile: resilient:\n  > fallback:\n    openai:first\n    `backup`\n",
        "> profile: resilient:\n  > if: `ready`:\n    > fallback: openai:first\n"
        "  > else:\n    > fallback: `backup`\n",
        "> capability: tools:\n  > fallback: openai:backup\n",
        "> capability: tools:\n  > if: `ready`:\n    > fallback: openai:backup\n",
    ],
)
def test_fallback_parses_in_model_selection_scopes(source: str) -> None:
    tree = Parser(LANGUAGE).parse(source.encode())
    assert not tree.root_node.has_error, tree.root_node


def test_fallback_single_and_block_values_have_stable_fields() -> None:
    source = b"> fallback: openai:first\n> fallback:\n  openai:second\n  `choose_model()`\n"
    root = Parser(LANGUAGE).parse(source).root_node
    assert not root.has_error, root
    single, block = root.named_children
    assert single.type == block.type == "fallback_directive"
    value = single.child_by_field_name("value")
    assert value.type == "directive_value"
    assert not value.named_children
    assert value.text.strip() == b"openai:first"
    body = block.child_by_field_name("body")
    assert body.type == "fallback_body"
    entries = body.named_children
    assert [entry.type for entry in entries] == ["fallback_entry", "fallback_entry"]
    values = [entry.child_by_field_name("value") for entry in entries]
    assert [value.type for value in values] == ["directive_value", "inline_python_expr"]
    assert [value.text.strip() for value in values] == [b"openai:second", b"`choose_model()`"]


@pytest.mark.parametrize(
    "query_path",
    [
        GRAMMAR_ROOT / "queries/highlights.scm",
        GRAMMAR_ROOT / "bindings/python/tree_sitter_kedi/queries/highlights.scm",
        GRAMMAR_ROOT.parent / "notebook/src/kedi_notebook/static/grammars/kedi/highlights.scm",
        GRAMMAR_ROOT.parent / "kedi-zed/languages/kedi/highlights.scm",
    ],
)
def test_fallback_and_model_have_the_same_keyword_capture(query_path: Path) -> None:
    source = b"> model: openai:primary\n> fallback: openai:backup\n"
    tree = Parser(LANGUAGE).parse(source)
    captures = QueryCursor(Query(LANGUAGE, query_path.read_text())).captures(tree.root_node)
    assert {b"model", b"fallback"} <= {node.text for node in captures["keyword"]}
