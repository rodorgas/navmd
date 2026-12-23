# navmd

A command-line tool that serves a folder of markdown files so they can be browsed and read in the web browser.

## Language

**Root**:
The folder a single run of navmd serves. Nothing outside it is reachable.
_Avoid_: Workspace, vault, project, base dir

**Document**:
A markdown file inside the Root, readable as a rendered page.
_Avoid_: Page, note, post

**Image**:
An image file inside the Root, viewable on its own or embedded in a Document.
_Avoid_: Asset, media, attachment

**Explorer**:
The sidebar showing the Root's folder tree, limited to folders that lead to a visible Document or Image.
_Avoid_: File browser, nav, tree view

**Outline**:
The sidebar listing the headings of the open Document.
_Avoid_: Table of contents, TOC, index

**Ignored**:
Left out of the Explorer because it is hidden or matched by a `.gitignore`, unless the run asks to show everything.
_Avoid_: Excluded, filtered, private
