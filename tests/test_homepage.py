"""Offline checks for the public information page (Python standard library)."""

from html.parser import HTMLParser
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[1]


class Homepage(HTMLParser):
    """Collect semantic text blocks and the elements present in the document."""

    text_tags = {"title", "main", "h1", "footer"}

    def __init__(self):
        super().__init__()
        self.elements = []
        self.blocks = {tag: [] for tag in self.text_tags}
        self.open_blocks = []

    def handle_starttag(self, tag, attrs):
        self.elements.append((tag, dict(attrs)))
        if tag in self.text_tags:
            chunks = []
            self.blocks[tag].append(chunks)
            self.open_blocks.append((tag, chunks))

    def handle_endtag(self, tag):
        for index in range(len(self.open_blocks) - 1, -1, -1):
            if self.open_blocks[index][0] == tag:
                del self.open_blocks[index:]
                break

    def handle_data(self, data):
        for _, chunks in self.open_blocks:
            chunks.append(data)

    def text(self, tag):
        return [" ".join("".join(chunks).split()) for chunks in self.blocks[tag]]


class HomepageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.page = Homepage()
        cls.page.feed((ROOT / "index.html").read_text(encoding="utf-8"))
        cls.page.close()

    def test_identifies_the_service_and_age_restriction(self):
        title, = self.page.text("title")
        heading, = self.page.text("h1")
        self.assertIn("OPENXXX", title)
        self.assertRegex(title.lower(), r"adults[\s-]+only")
        self.assertRegex(heading.lower(), r"adults[\s-]+only")

    def test_states_the_inclusive_18_year_minimum_and_its_conditions(self):
        main, = self.page.text("main")
        self.assertRegex(main, r"(?i)\b18\+\s+age[- ]restricted\b")
        self.assertRegex(main, r"(?i)\blimited to\b[^.]*\b18 or older\b")
        self.assertRegex(main, r"(?i)\bsubject to\b[^.]*\blocal laws\b")
        self.assertRegex(main, r"(?i)\bsubject to\b[^.]*\baccess[- ]control checks\b")

    def test_explains_third_party_age_assurance_without_waiving_obligations(self):
        main, = self.page.text("main")
        self.assertRegex(main, r"(?i)\bage assurance\b[^.]*\bindependent verification provider\b")
        self.assertRegex(main, r"(?i)\bverification result\b[^.]*\bdoes not remove\b[^.]*\blocal laws\b[^.]*\bterms\b")

    def test_identifies_the_operator_and_points_to_official_contact_information(self):
        footer, = self.page.text("footer")
        self.assertRegex(footer, r"(?i)\boperator:\s*OPENXXX\b")
        self.assertRegex(footer, r"(?i)\bcontact:\s*[^.]*\bofficial account\b[^.]*\blegal notices\b")

    def test_discloses_that_the_page_does_not_stream_media_or_verify_age(self):
        footer, = self.page.text("footer")
        self.assertRegex(footer, r"(?i)\bdoes not host or stream media\b")
        self.assertRegex(footer, r"(?i)\bdoes not\b[^.]*\bperform age verification\b")

    def test_has_no_embedded_media_players_or_verification_controls(self):
        interactive_tags = {"audio", "video", "iframe", "embed", "object", "form", "input", "script"}
        self.assertFalse(interactive_tags.intersection(tag for tag, _ in self.page.elements))

        for tag, attrs in self.page.elements:
            with self.subTest(tag=tag):
                for name, value in attrs.items():
                    self.assertFalse(name.startswith("on"), f"Unexpected inline handler: {name}")
                    if name in {"href", "src"} and value:
                        self.assertIsNone(re.match(r"\s*javascript:", value, re.IGNORECASE))


if __name__ == "__main__":
    unittest.main()
