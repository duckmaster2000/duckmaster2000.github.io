# Improvements log

Small fixes made one at a time on the `small-improvements` branch. Each line says what changed and what could
not be fixed. This file stays in the repository; the website build leaves it out.

## Changes

1. **Teacher page, Export:** a title or description with a backslash (`C:\Notes`, `\x`, `\N`) made the exported
   `.py` file invalid Python, so the desktop app could not import it. Backslashes are now doubled in the
   file's docstring (the `TITLE` line was already safe), and a test checks such a file parses without warnings.
   Not fixed: `manim-teaching/app/lecture_io.py` (the desktop app's own exporter, copied here) has the same bug;
   it should be fixed in Manim Teaching itself and copied over, not changed only here.

2. **Lectures page and player:** when the list of lectures or a lecture's manifest could not be loaded (offline,
   a server error, a damaged file), the page said "No lectures are published yet" or "This lecture is not on the
   website yet". It now says which it was: no connection, an error number, or a damaged file; only a real 404
   keeps the old wording. Same notice element, no visual change.
3. **Problemset tab and mock tests:** when the problem bank failed to load, the notice read like "Failed to fetch
   Check the connection and reload the page." (the browser's own words, no full stop), and a damaged bank file
   showed a JSON parser error followed by advice about the connection. `loadBank` now gives one whole sentence
   for each case: no connection, an error number, or a damaged file. The Teacher page's Problems row shows the
   same sentences. The Lessons tab's practice panel keeps its own message. While testing, the Problemset and
   Lessons-panel browser suites each timed out once at 390 wide, in steps that wait for the mock GitHub server
   started just after a long Teacher-page run; both passed when run again. Not a site problem as far as I can tell,
   but worth knowing if they time out again.
4. **Model builder:** downloading a dataset while offline, or losing the connection part way, showed the
   browser's own "Failed to fetch" or "network error" in the toast. It now says the website could not be reached,
   or that the download stopped part way, and to check the connection and try again. A new browser test
   (download failures, at 1280 and 390) covers both. The Lessons suite timed out once at both widths, waiting for
   a lecture video, right after two site rebuilds; it passed at both widths when run again.
5. **Lessons tab, Import:** the chosen file was read whole before anything was checked, so picking a video by
   mistake could freeze the tab; files over 25 MB are now refused at once (an export is the workspace from
   localStorage, a few MB at most). And any failure, even one after the visitor had confirmed, was reported as
   "That file isn't an exported workspace"; now only a bad file is, and a file that cannot be read says so.
   The folders browser suite now tests Import: a file that is not an export, one far too large, and a real one.
6. **Website build (`site.py`):** a lecture whose meta.json had a value of the wrong type stopped the whole build
   (a numeric `"title"` made publish fail with `AttributeError`, so no page of the site was updated), or was sent
   to render with a `"scene"` that is not a name. Such a lecture is now reported like any other bad meta.json
   (on the run and on the Teacher page) and left out, and the rest of the site builds. Checked: title, author,
   description, scene, scenes and requires. A new test covers each.
7. **Problemset, problem pages:** ← and → now go to the previous and next problem of the list, like the
   Previous and Next links (not while typing an answer, with a modifier key held, or with a dialog open). No
   visible change; the links only gained a `data-step` attribute. Not done: telling visitors the keys exist
   would need new text on the page (an idea for later).
8. **Lecture player:** a link with a fractional slide number (`&slide=10.7`, from a hand-edited link) asked for a
   clip named `9.7.mp4`, which does not exist, so the player showed its load error. The number is now rounded
   down to a whole slide. The player test covers it. (While checking, one player run timed out once in an earlier
   step and passed when run again.)
9. **Teacher page:** when the GitHub token stopped working after sign-in (it expired or was revoked), the page
   still looked signed in and every button failed with "GitHub did not accept the token". Now the first such
   answer forgets the token and goes back to the sign-in form, saying why, so a new token can be pasted at once.
   Not done: the Problemset tab's and Lessons tab's teacher tools use the same token but only read it, and keep
   their current behaviour (their actions show GitHub's message).
10. **Teacher page, upload:** GitHub refuses any file over 100 MB, but the page found out only while uploading,
    after some files had already gone up, and then showed GitHub's own error. The upload plan now checks every
    file first and names the ones that are too large, before anything is sent. A test covers 100 MB exactly and
    one byte over. Not fixed: two runs of the teacher-page browser suite timed out, at different
    steps that this change doesn't touch ("details" once, "new lecture from the template" once). The next run passed
    all 22 steps at both widths. It looks like a timing problem in the test harness, but I haven't found the cause.
11. **Teacher page, following a run:** after an upload, "Render again", a check or a draft, the page wrote the run
    it was following straight into the browser's session storage. Where storage is switched off (blocked cookies
    and site data, some private modes), that write threw, and the page never showed the run's progress. These
    writes now go through the page's existing safe storage helper. The list of runs already followed is also kept
    in memory, so with storage off a second click still follows its own run rather than the one just finished. A
    new browser test follows two runs in a row with storage switched off; it fails on the old code with the
    page's uncaught SecurityError. Not fully explained: the round 10 time-outs. In one stuck run the page had
    finished its work while the test harness was still waiting, because the harness's connection to Chrome had
    stopped delivering messages. In another, a request from the page to the local test server stayed open for
    over 10 seconds. Chrome itself was idle both times. The harness (outside the repository) now reconnects when
    Chrome stops answering, and prints any requests still open when a step fails.
12. **Mock tests, shared links:** a test link (`test.html?set=…`) quietly dropped any problem that had since left
    the bank, so a class could get 8 problems instead of the 10 the teacher picked, with no explanation. The
    test's intro now adds one sentence saying how many problems are left out. Repeated or empty ids in the link are
    not counted as missing. A Problemset browser test covers both cases.
13. **Model builder, Open model:** any file was read whole into memory, so a dataset picked by mistake could
    freeze the tab. A file that couldn't be read was also called "not a model saved from here". Files over 10 MB
    (a saved model is a few KB) are now refused before reading, and a read failure says the file couldn't be
    read. The builder's browser test now opens a too-large file, a broken file and a real saved model.
14. **Problemset, list links:** problems were looked up by id in a plain object, so an id in the address that
    happens to be a built-in property name (`?set=toString`, say, from a mistyped or damaged link) found a
    JavaScript function instead of nothing. The page threw an error and stayed blank. The lookup now checks only
    the page's own entries. A Problemset browser test opens such a link. (The build already rejects a meta.json
    that isn't a JSON object, so nothing was needed there.)
15. **Website build, state.json:** if the `state.json` kept in the lectures release were damaged (cut short, or
    edited by hand into something other than a JSON object), every later run of the workflow would stop with a
    Python traceback. It now stops with a sentence saying the file is damaged and what to do: delete it from the
    release and run again, which renders every lecture once more. A build test covers broken JSON, a list, and
    a "lectures" value that isn't an object. Not done: a state.json whose individual lecture entries have the
    wrong shape is still not checked.
16. **Website build, state.json records:** this finishes what change 15 left undone. A lecture's record in
    state.json that isn't an object, or whose "ok" or "failed" part isn't one, used to crash every run. Such a
    record is now dropped with a warning on the run's page naming the lecture, which then renders again and gets
    a good record. A build test covers three kinds of damaged record.
17. **Mock tests, time per problem:** a running test saved the time spent on the current problem only on
    `beforeunload`, which phones often skip when they close a background tab. That time, shown per problem on
    the results, was then lost. (Answers were already saved as they were typed.) The test now saves on
    `pagehide` and whenever the tab goes into the background. A Problemset browser test hides the tab
    mid-test and checks the time was saved.
18. **Mock tests, keyboard:** problem pages already moved with ← and → (change 7), but a running test did not.
    The arrow keys now go to the previous and next problem, like the Previous and Next buttons. They are
    ignored in answer fields (where they move the cursor or change a choice), with a modifier held, or with a
    dialog open. A Problemset browser test covers moving, the first problem, and typing in a field.
19. **Lessons, practice problems:** when the problem bank couldn't be loaded, the list under a Manim lecture always
    said "Check the connection", even when the website was answering with an error or the bank was damaged. It
    now gives the same specific sentence as the Problemset pages (offline, error N, or damaged). Also, a bank whose
    "problems" or "folders" wasn't a list made the loader throw a raw JavaScript TypeError; that now counts as a
    damaged bank. Tests: two more loader cases in the problem checks, and a practice-panel browser test for
    offline and error 503.
20. **Adding problems to a lecture (Problemset and Lessons):** the change is a commit to the lecture's meta.json.
    If that file on GitHub had been hand-edited into something unreadable, the teacher saw a raw parser error
    such as "Unexpected token … in JSON". If it was valid JSON but not an object (a list, say), the change was
    committed on top of it, writing the damaged file back. Both now stop before committing, with a sentence
    saying the file can't be read and to fix it on GitHub; GitHub's own errors still pass through unchanged.
    The problem checks now cover changeLecture with broken, list and null files, a good file, and an offline
    error.
21. **Teacher page, a meta.json that can't be read:** Edit and Problems build the new meta.json from what they
    read, so on such a lecture they started from nothing. Saving wrote a file without the lecture's "scene" (or
    with only its problems), and the lecture still couldn't be built. Both now explain instead, with a link to
    edit meta.json on GitHub, and offer nothing to save. A Teacher-page browser test plants a broken meta.json
    and checks that Edit and Problems explain and that nothing is committed. (This replaces an idea logged with
    change 20.)
    Still not fixed (test harness, not the site): in the full Teacher-page suite, the step that uploads the
    15 MB exported lecture sometimes stalls for more than 20 seconds. Profiled on its own in the same browser,
    that upload takes 0.4 s and the page always answers within 10 ms, so the cause is outside the page. It
    passes on a rerun.
22. **Website build, problem files:** Python's JSON reader accepts `NaN` and `Infinity`, but a browser's does
    not. A problem file with one in a field the checks don't look at (an extra "notes", say) went into
    bank.json as is, and every visitor's browser would then reject the whole problem bank as damaged. Problem
    files are now read strictly, so such a file is left out and reported like any other invalid one. A build
    test plants a `NaN` and checks that bank.json stays valid JSON.
23. **Website build, a guard between the two problem checks:** problems are checked twice, by the build
    (Python) and again in the browser (JavaScript), which silently drops what it rejects. If the browser were
    ever stricter, a problem would pass the build and then vanish from the site with no warning. A new build
    test runs both checks on every real problem plus 50 edge cases (wrong types, missing fields, bools, floats).
    It fails if the browser would drop anything the build keeps. They agree today: where they differ, the build
    is the stricter one, which is safe. The test does fail when a browser-only rule is added.
24. **Problemset, publishing a new problem:** its file name and number were chosen from the page's bank.json,
    which is only as new as the last website build. A problem published since then (by another teacher, or
    from another tab) was invisible to it. A new problem with the same title then got the same file name, and
    its commit overwrote the other problem. Or it got the same number, and the build dropped one of the two.
    Before publishing a new problem, the page now lists problems/ on GitHub, reads any files newer than its
    bank.json, and picks a free name and number. A Problemset browser test plants a newer problem and checks
    that it is untouched and that the new one gets the next name and number.
    Also found the cause of the stalls in the browser tests (changes 10, 11 and 21): this machine's disk
    sometimes takes over 20 seconds to read a file it hasn't read lately (51 KB took 22 s). A local test server
    waiting on such a read holds up the page, and the test times out with everything idle. The site's code was
    not at fault. Reading the site's files once before a run avoids it.
25. **Problemset, publishing the class folders:** this writes the whole problemset/folders.json from what the
    page read, which comes from the last website build. A change another teacher (or another tab) had published
    since was overwritten without a word. Before publishing, the page now reads the file on GitHub, tidies it
    the way the build does, and compares it with what it started from. If they differ, it publishes nothing and
    says to reload and make the change again; the unpublished change stays on screen. A Problemset browser test
    renames a folder on GitHub mid-edit and checks that the rename survives. Not done: merging the two changes
    automatically (a bigger change).

26. **Teacher page, Edit and Problems:** both saved the whole meta.json from the copy the page read at its
    last Refresh. A change made on GitHub since then was overwritten without a word: for example, problems
    attached from the Lessons or Problemset tab, or another teacher's edit. Each save now reads meta.json from
    GitHub first and changes only its own fields: title, author, description, quality and "show on the
    website" for Edit, and the problem list for Problems. Whether Edit renders is decided from the file as it
    is on GitHub. If the file has gone or can no longer be read, nothing is saved and the page says why. A
    Teacher-page browser test changes meta.json on GitHub while each form is open and checks that the change
    survives the save. Not done: when two people edit the same field, the later save still wins (warning about
    that would be a bigger change). Test harness (outside the repository): when the connection to Chrome went
    quiet, the reconnect took about 20 s and was counted against the step's wait. Samples showed Chrome itself
    idle during this, so a wait now adds back the time lost to a reconnect.

27. **Teacher page, an open Edit or Problems form:** the lecture list is drawn again whenever a run ends,
    Refresh is pressed or a render is started, and that closed the open form. Whatever had been typed or
    attached but not saved was lost: for example, a teacher editing one lecture while another one finished
    rendering. An Edit or Problems form now stays open under its lecture through a redraw, with its contents.
    Details, error rows and the "meta.json can't be read" notice still close, since what they show may have
    changed, and a form closes if its lecture is gone. A Teacher-page browser test types into Edit and attaches
    a problem, presses Refresh, and checks both survive while Details closes. Test harness (outside the
    repository): the two local test servers accepted only 5 waiting connections, and a refresh opens about 7
    at once. This was the cause of the occasional "ERR_SOCKET_NOT_CONNECTED" and "fetch failed" in the test
    runs. In bursts of 60 requests about half failed before and none after raising the limit to 128.

28. **Problemset and Lessons tabs, a sign-in that stopped working:** these tabs use the Teacher page's GitHub
    sign-in. When GitHub stopped accepting it (expired or revoked), every teacher action there said only "GitHub
    did not accept the token…", with nothing on this page to fix it. The message now ends "Sign in again on the
    Teacher page, then reload this page." The Teacher page itself is unchanged: it already goes back to its
    sign-in form. A Problemset browser test makes GitHub refuse the token mid-session, tries to add a problem
    to a lecture, and checks the message and that nothing was committed. (This finishes what change 9 left out.)

29. **Website build, class folders:** an entry in problemset/folders.json that wasn't a problem id stopped the
    whole website build with "TypeError: unhashable type". For example, `{"id": "..."}` copied from the format of
    a lecture's meta.json. Such an entry is now left out with a warning that says what a folder lists, and the
    rest of the folder is kept. (The Problemset page's own check of the folders already ignored such entries.)
    A build test covers an object, a list, a number and null. The built bank.json for the real repository is
    unchanged. No page changed, so the browser suites were not rerun.

30. **Website build, "website" in meta.json:** the build only asked whether the value was "truthy". So a
    hand-written `"website": "false"`, in quotes, or `1`, counted as on: the lecture was rendered and
    published. A value that isn't true or false is now reported like the other wrong types in meta.json: the
    run and the Teacher page say `"website" must be true or false, without quotes, not "false"`, and the
    lecture isn't rendered until it's fixed. (Edit on the Teacher page fixes it, since it saves true or false.)
    Two cases were added to the build test for wrong types. Both real lectures are still published, and no page
    changed.

31. **Lessons, uploaded recordings when the browser's storage is full:** deleting an item or a folder,
    importing a workspace and resetting to the template all deleted the uploaded recordings they no longer
    needed, without checking whether the new workspace had actually been saved. With storage full, the save
    failed (a "Could not save" note, then covered at once by "Deleted." or "Imported."), so the old copy came
    back after a reload with its recordings gone. Now the recordings are deleted only after the save works.
    If the save fails, the change is undone, the dialog stays open and "Could not save" stays on screen. With
    storage blocked from the start (when the page already says changes won't be kept), these still work for
    the visit and leave the recordings alone. A Lessons browser test plants a recording, fills the storage,
    tries all four actions and checks that nothing changed. It then frees the storage and checks that a delete
    removes the recording. Test harness note: the lesson suite's video steps time out when the clips haven't
    been read from disk yet. Reading them first fixes it, and the old and new code then both pass.

32. **Model builder, a dataset file that isn't what it should be:** if a download arrived as something else,
    such as a Wi-Fi sign-in page (common on school and café networks) or a damaged copy, the visitor was told
    "Offset is outside the bounds of the DataView" for MNIST, or "The source image could not be decoded" for
    CIFAR-10. Each file is now checked: the gzip must unpack, the IDX header must say bytes with the right
    number of dimensions, the data must be as long as the header says, there must be one label per image, and
    the CIFAR pictures and label files must have their exact sizes. Otherwise the message is "Couldn't read
    datasets/…: what arrived isn't the dataset file (a Wi-Fi sign-in page or a damaged download can do this).
    Reload the page and try again." The real MNIST, Fashion-MNIST and CIFAR-10 files were checked against the
    same limits. A Model-builder browser test serves a sign-in page and a damaged gzip, checks the message for
    MNIST and CIFAR-10, and checks that the real MNIST and CIFAR-10 files still load.

33. **Problemset, your own problems and folders kept in the browser:** when the saved copy couldn't be read
    (damaged), or one of your problems failed a check (for example after a site update made a check
    stricter), the page left it out without a word. The next change you saved then erased it for good. The
    saved text is now kept aside under `prep.problemset.v1.unreadable` before anything can write over it,
    as the Lessons tab already does with its workspace. Nothing on the page looks different. A Problemset
    browser test plants a copy with a problem that fails a check, a folder that can't be read and a damaged
    copy. It checks that the copy is kept aside and survives the next save, and that a copy which reads in
    full sets nothing aside. Not done: a way to see or bring back what was set aside (that needs new UI; see
    the ideas below).

34. **Lessons, a saved workspace with parts the page can't use:** a copy that didn't parse at all was already
    kept aside, but one that parsed while holding a folder, item or link the page leaves out was trimmed
    silently. Examples are a YouTube item whose address isn't a video, or a link that isn't http(s). The next
    save then erased those parts. Now, if loading leaves out any folder, item or link, the saved text is kept
    under `prep.workspace.v1.unreadable` as well (the same place as before). Nothing on the page looks
    different. A Lessons browser test plants a copy with a bad YouTube item and a `javascript:` link. It checks
    that the copy is kept aside and survives the next save, and that a copy saved by the page sets nothing
    aside.

35. **Mock tests, a damaged saved test:** a test in progress is saved in the browser and picked up again when
    its link is opened. Only the saved copy's name and problem list were checked. If anything else in it was
    damaged, the page threw an error and stayed blank every time that test's link was opened, until the
    browser's storage was cleared. The causes are a problem number past the end, or an answer, mark, time or
    flag of the wrong type, such as a copy left by another version of the page. The saved copy is now mended
    on reading. A wrong problem number goes back to the first. Answers are kept only if they fit their
    problem (text for a written answer, a list for one in parts). Marks, times and flags of the wrong type
    are dropped. Damaged entries in the list of finished tests are left out too. A Problemset browser test
    plants such a copy and history, and checks that the test opens, keeps the usable answer, finishes and is
    added to the history. While writing it I found that leaving the test page saves the test (change 17), so
    a copy must be planted from another page. The first version of the test missed this.

36. **Problemset, Lessons and mock tests, a damaged practice-progress record:** which problems a student
    has solved is kept in the browser (`prep.practice.v1`). If that record held a number or a text instead of a
    list of problems, every Check threw "Cannot create property … on number" and nothing was marked. If it held
    a list, every result was silently lost when written back. Such a record now counts as no progress, so
    checking works and progress is kept again from then on. A Problemset browser test plants a number, a text
    and a list, answers a problem each time, and checks that it's marked solved and kept. One run of the
    Teacher-page suite (which shares this file) logged two Google Fonts requests that timed out on the
    internet connection. It passed cleanly on a rerun.

37. **Website build, a support package that isn't there:** a lecture's meta.json can list support packages
    (`"requires": ["_shared"]`, folders under manim-teaching/lectures/). If one was misspelt or never added, the
    build sent the lecture to render anyway, and it failed minutes later with an import error. If a name wasn't a
    plain folder name, changes to that package also didn't make the lecture render again. Planning a render, a
    check or a draft now warns about each such entry on the run's page. The lecture is still rendered, because it
    may not import the package at all. A new website-build test covers a missing folder, a name like "../x", a
    package that exists, and a check run. The Teacher page shows only a failed run's errors, so it doesn't show
    these warnings. That's left as it is.

38. **Model builder, a damaged run history:** past training runs are kept in the browser
    (`prep.builder.history.v1`). A record was kept if it merely had an id, a model, settings and a result. So a
    record missing its dataset or curves, or holding a value of the wrong kind, threw while the Train tab drew
    the history, and the whole panel stopped. Load also copied a record's settings straight into training, so
    an odd learning rate or optimizer name would break the next run. Each saved run is now repaired the way the
    saved model's settings already were: settings outside what the page offers go back to the defaults, and
    missing numbers count as none. Runs that can't be shown are left out, and the stored text is kept aside
    first (`prep.builder.history.v1.unreadable`), as the Lessons and Problemset tabs do. The saved settings
    also no longer accept names like "constructor" as an optimizer or a loss. A Model builder browser test
    plants a history with a good run, a run with wrong values, a run without its dataset, junk, and a repeated
    id. It checks that two runs show, that Compare draws, and that Load puts back sensible settings.

39. **Model builder, opening a model file with long block ids:** blocks in a model file are named by ids, and
    the wires say which ids they join. Ids longer than 40 characters (from a hand-made or generated file) were
    shortened, but the wires kept the long ids. So every wire pointed at a block that wasn't there: the model
    opened with no wires, "Opened …" still showed, the code view said to finish the model, and the next reload
    dropped the wires for good. Wires now follow their blocks to the shortened ids. Two ids that differ only
    after the 40th character stay two blocks. A position written as 1e400 (Infinity to a browser) put a block
    out of reach; positions are now kept to ±100,000. A Model builder browser test opens such a file and
    checks that every wire is drawn and saved and that the PyTorch code covers the whole model.

40. **Problemset, writing a multiple-choice answer:** the "Right:" menu remembered the right option by its
    place in the list. Deleting a line above it, or adding one, quietly made a different option the right one.
    With 3, 4 and 5 and "4" right, deleting "3" made "5" right, and saving stored that wrong answer. The menu
    now follows the right option by its text when lines move. While its own line is being typed in, it keeps
    its place. If the right option itself is deleted, the menu still moves to the line that takes its place,
    as before. The Problemset browser test now deletes and adds lines around the right option, and edits it.

41. **Lecture player, trying again after the connection drops:** when a slide's clip couldn't load, the player
    said "Check the connection and try again". But trying again never worked: the player saw it already had
    that clip's address, didn't ask for it again, and waited for an answer that never came. So with the
    connection back, Next showed "Loading…" until the page was reloaded. The same happened to the next slide's
    clip if it failed while being loaded ahead. A clip that failed is now asked for again. A new player browser
    test blocks the clips while a lecture opens, checks the message, lets them through, and presses Next. The
    Lessons tab, which shows the same player, passes its suite at both widths.

42. **Teacher page, a damaged exported lecture:** an exported lecture is one .py file holding the lecture's
    folder. If its meta.json held `null`, choosing the file stopped with "Cannot read properties of null", and
    the form never opened. If it held a text, uploading stopped with "Cannot create property 'scene' on
    string". If it held a list, the uploaded meta.json lost the scene and title. If a file inside wasn't
    valid base64, the browser's own words showed ("Failed to execute 'atob'…"). A meta.json that isn't an
    object is now read as empty, so the form fills in from the file's own title and class, as for one with
    no meta.json. A damaged file inside, or a payload that isn't a list of files, now says "This exported
    lecture is damaged: its contents cannot be unpacked." A Teacher-page browser test builds such files and
    checks the form, the meta.json that would be uploaded, and the message.

43. **Model builder, reading a model file strictly:** blocks of an unknown type are left out when a model
    file is opened. But a type that happens to be a name every JavaScript object has ("constructor",
    "__proto__") passed that check and then failed. The whole file was refused as "not a model saved from
    here" over one odd block. Only the builder's own block types count now. On/off settings (bias, affine,
    match the dataset…) were read with JavaScript's Boolean(), so "false" in quotes, in a hand-edited file,
    turned the setting on. Now true and false count, with or without quotes, and anything else uses the
    block's default. Everything the page saves already writes true or false, so models saved here open as
    before. A Model builder browser test opens a file with both kinds of blocks and checks the blocks, the
    saved setting and the PyTorch code (bias=False).

44. **Lessons and Problemset, a lecture's sections after a moment offline:** both tabs ask for a lecture's
    manifest to name its sections. When that request failed for lack of a connection, the failure was kept for
    the rest of the visit. Practice problems under a lesson said "after section 18" instead of "after “Other
    bases”". A teacher's "Add to a lecture" menu offered only "With the whole lecture", even once the
    connection was back, until the page was reloaded. A request that couldn't reach the website is now
    asked again the next time it's needed. A lecture that has no manifest (not published yet) is still asked
    only once. Browser tests in both suites block the manifests, check the fallback, let them through, and
    check that the titles and sections come back without a reload.

45. **Problemset, the browser's problem check and the build's:** the two are meant to accept the same
    problems. The browser looked a problem's type and source up in a plain object, so names every JavaScript
    object has ("constructor", "toString", "hasOwnProperty") counted as valid there, while the build rejected
    them. A teacher could publish such a problem from the Problemset tab, and the build then left it off the
    site. The browser now accepts only the real types and sources. The website-build test that compares the
    two checks now also tries these names. It checks that the browser drops what the build drops for them,
    not only that it keeps what the build keeps. It can't check that second direction for every case,
    because the browser rightly accepts problems without a number (your own) and can't tell 1.0 from 1.

46. **Model builder, the code checker:** the "write the code" practice reads the student's PyTorch with a small
    checker (js/builder/pycheck.js), which had no automated test. Trying it on odd code turned up three
    faults. `nn.constructor(1)` threw a TypeError out of the checker, so Check did nothing and the console
    showed the error. A name every JavaScript object has, like `bias=toString`, counted as defined, so code
    that fails in Python passed. Very deep nesting overflowed the stack, with the same result as the first.
    Names are now looked up only among those the code defines and the builder knows: nn.constructor isn't one
    of the builder's blocks, and "toString" isn't defined. Any error that isn't the student's mistake is
    reported as the checker's own limit ("nested too deeply", or "couldn't follow this code; it may still be
    right"), and the page keeps working. A Model builder browser test types each of these and checks the
    message. The answer box's small calculator has the same kind of lookup ("constructor(2)"), but there it
    only ever gives back the same number or nothing, so it was left alone.

47. **Model builder, the code checker knows int():** students often work a layer's size out with /, then
    write it as `int(784 / 2)`. The checker answered "“int” isn't defined", although the code runs in
    PyTorch. int() now works as in Python: on numbers (cut towards 0), True/False, whole-number text, and
    x.size(0). Anything else, or the wrong number of values, gets a plain message. A Model builder browser
    test checks both. Not fixed: the checker treats Python floats as plain numbers. So `nn.Linear(784,
    784 / 2)` passes it, though PyTorch refuses a float size of 392.0. Telling floats from whole numbers
    touches about twenty places in the checker, so it's in the ideas below instead.

48. **Tests for the Model builder's code checker:** rounds 46 and 47 fixed three faults in the "write the
    code" checker, and it still had no test of its own. The website-build tests (test_site.py) now include
    CodeCheckerTest, which runs js/builder/pycheck.js in Node. It covers typical models (Sequential, a class
    with conv, pool and F.relu, x.view(x.size(0), -1), a skip connection, torch.cat, int()) and common
    mistakes. It checks what the checker says and on which line. The same command,
    `python3 -m unittest test_site`, runs it, and it is skipped without Node. Against the checker from
    before round 46 it fails: the nn.constructor case stops Node with a TypeError. This is a first step
    towards the float work in the ideas list.

49. **Mock tests, damaged saved form choices:** the form that makes a test remembers your last choices in the
    browser (`prep.test.form`). If that copy held a value of the wrong kind (from a damaged copy or another
    version of the page), the form could fail to open at all: a list of chosen lectures that wasn't a list stopped
    the page with an error and left it blank, and an unknown "covers" value showed no choice selected while the test
    was made from Everything. Each saved choice is now checked, and one that doesn't fit is replaced by the form's
    usual choice. Problemset suite: a new step plants five damaged copies and checks that the form opens with the
    usual choices and still makes a test (it fails on the old code). Nothing left undone.

50. **Teacher page and Problemset, GitHub asking to slow down:** when many requests go to GitHub in a short time
    (an upload of many files, say), GitHub can refuse for a while with its "secondary rate limit", which comes with a
    wait in a `retry-after` header or only in its message. The pages read that as a token without rights and said
    "The token is not allowed to do this … It needs to be able to change the repository's contents", sending the
    teacher off to remake a token that was fine. Now it reads "GitHub's limit on requests was reached. Try again in
    N min." (or "later" when GitHub gives no wait), as the hourly limit already did; a real refusal still says what
    the token needs. Teacher page suite: a new step checks four answers (fails on the old code). Nothing left undone.

51. **Teacher page and Problemset, an answer that isn't GitHub's:** on a network that puts its own sign-in page in
    front of the internet (a café's or a school's), or when an answer was cut off on the way, a request "succeeded"
    with something that wasn't GitHub's JSON, and the page showed a JavaScript error such as "Cannot read
    properties of null (reading 'object')". Now it says "GitHub's answer could not be read. Check the internet
    connection; if this network asks you to sign in on a web page first, do that, then try again." Teacher page
    suite: a new step tries a sign-in page, a cut-off answer, an answer broken off while read, a good answer and an
    empty one (the old code gives the JavaScript error for a sign-in page and a cut-off answer). Not done: an answer that is good JSON
    of the wrong shape (`{}`, say) still ends in a JavaScript error further on; GitHub doesn't send those.
52. **Lessons, a Problem item (asked for):** the item dialog has a sixth type, Problem, with the bank's problems in
    a list by number, grouped by round; choosing one fills in the title. The lesson shows the problem as its
    Problemset page does (answer, Check, hints, the answer) through a new `&embed=1` mode of that page, which hides
    the header, the back and next links and the side column, and makes the lesson's frame as tall as the problem.
    Answers given in a lesson count on the Problemset tab. A problem no longer in the bank shows the page's own "There
    is no problem" message. New Chrome suite (11 steps, 1280 and 390): the dialog, a refused save without a problem,
    the title, the saved item, the hidden parts, the frame's height, a wrong answer and a hint, a right answer counted
    on the Problemset page, reload and edit, a missing problem, damaged saved items dropped, and no overflow.
53. **Every page, a light mode (asked for):** a sun / moon button at the end of each page's header switches to
    light colours (warm paper, the same amber, darker greens and reds for contrast) and back. The site stays dark
    unless light is chosen; the choice is kept in this browser (`prep.theme`) and a page never shows the other
    colours first (js/theme.js runs in `<head>`). Pages shown inside a lesson follow at once. The lecture player and
    slides keep their own colours. The Model builder's charts read the palette and redraw. Dark mode compared pixel
    by pixel with the version before, at 1280 and 390, on ten pages: only the button and the tabs moved to make room
    for it differ. New Chrome suite (6 steps, both widths): dark by default with one button in every header, light
    kept across pages, a lesson's problem frame following the switch, dark again forgetting the choice, the
    builder's redraw, and storage switched off.
54. **Lessons, a stray "false" under every slide, video and image (reported):** the lesson viewer put its parts in with
    the DOM's own `append`, which writes the "practice" box's `false` (shown only for Manim items) as text. It now uses
    the page's `append()` helper, which leaves out parts that don't apply. The Problem suite has a new step that opens
    every item of the starting lessons and looks for "false", "null" or "undefined" text (it fails on the old code).
    (Reverted on main in pull request #10 after the Problemset page stopped loading; that was the Pages deploy race,
    not this change, so it is made again here.)
55. **Lessons, an open folder in six squares, and dragging (asked for):** a folder now opens on six squares, one per
    type (Manim, YouTube, Recordings, Web pages, Problems, Slides), each with its count, its first titles and, in
    Developer mode, a + that starts a new item of that type. A square lists only its items beside the viewer; Previous
    and Next go on to the next square that has items ("Web pages →"), then to the next folder; Back, Esc and the back
    link return to the squares, and a reload keeps the open square. A "By type / One list" switch beside the folder's
    title shows the old single list instead, and is kept in this browser. In Developer mode folders and items are
    dragged into a new order (a finger holds still for a moment first, so swiping still scrolls; Esc puts it back);
    in a square only its own items move, and the other types keep their places in the list. Also fixed: an empty
    folder's card ended in a stray "0". New Chrome suite (15 steps, 1280 and 390); the older Lessons suites now start
    in One list.
56. **Lessons, the folder's types as a list (asked for):** the six squares of change 55 are now a list, one row per
    type with its name, its first titles and how many it has, and the + to add one in Developer mode always in the
    row. Everything else (opening a type, Back, Previous and Next, One list, dragging) works as before. The squares
    suite is now the types suite (15 steps, 1280 and 390), checking the rows' order, titles and that they stack.
57. **Lessons, folder cards with an emoji or an image (asked for):** the cards no longer list their first titles ("But
    what is a neural network…", "and 2 more"); they show the folder's name and count, and a picture if it has one. The
    folder dialog has an Emoji field and an Image upload: the image is made at most 480 pixels on its longer side (WebP,
    else PNG or JPEG), kept as a data: address with the folder, so it is saved and exported with the lessons, and
    shown across the top of the card in place of the emoji; "Remove image" goes back to the emoji. Files that aren't
    images, broken images, images too detailed to keep, and a full storage are refused with a reason and change
    nothing. Saved copies with any other kind of picture address are cleaned up. New Chrome suite (9 steps, 1280 and
    390).
58. **Lessons, a tidier look (asked for):** folder cards are shorter now that they list no titles, with the count at
    the bottom so a row of cards lines up, and an open folder shows its emoji beside its name. (This change first
    also had a › on each type row and an "All folders / folder" line inside a type; main has since replaced the type
    rows with every item listed under its type (PR #13), so merging main dropped those parts.)
59. **Every page, a less cluttered header (asked for):** the subtitle "USA Artificial Intelligence Olympiad" is gone
    (it is the site name's tooltip now); on the Lessons tab it ran into the tabs and pushed the site's name off the
    left edge. The site's name never shrinks. The seven tabs sit closer (10px each side, no gap) in slightly smaller
    text, and Individual and Teaching are the same grey as the other tabs (Tailwind's grey had been winning). Where
    the tabs don't fit (about 640 to 850 pixels wide) they scroll inside the header with a fade, instead of the whole
    Lectures, Teacher and Problemset pages scrolling sideways as they did at 800 pixels, and the current tab is
    scrolled clear of the fade, measured again once the web fonts have loaded. Checked at 1280, 1060, 900, 800, 700
    and 390 on all six pages, in both themes. Couldn't fix here: types_test, folder_pic_test and lesson_test test
    the Lessons page as it was before PRs #13 to #15 and fail the same way on main alone; they need rewriting for
    the new layout.
60. **Accounts, Public and suggestions (asked for):** everyone now signs up (real first and last name, a
    username, email, password, and whether they're a student or teacher) and confirms their email before any page
    shows; there are Sign in, Forgot password and a new-password form from the emailed link. Accounts and what is
    shared live in Supabase (`supabase/schema.sql`, with row rules: names and emails only for moderators; anyone
    adds to Public, only moderators to Curated); `js/account.js` on every page, the project's public key in
    `js/accounts-config.js`. An account button by the light / dark one shows who is signed in and signs out.
    Individual's parts are now My lessons and My teaching materials, each with **+ Public** (a copy goes to Public
    of Lessons or Teaching at once) and **Suggest to Curated** beside its title. Lessons and Teaching have
    **Suggest a change** and **Suggest a lesson** (Teaching: **Suggest teaching material**) beside Curated and
    Public. Suggestions go to the moderators, who see a count on their account button and accept or decline each
    one (accepting a folder copies it into Curated or Public under its author's username); owners and moderators
    can take a shared folder down. Shared folders open like any other but can't be edited; recordings kept in a
    browser are left out of anything shared. Every folder card is now the same size, shape and colour: a picture
    band (image, emoji, or the name's first letter), the name and the count; two to a row on a phone. The
    moderators' addresses are added in Supabase (`supabase/README.md`), not in this repository; emailing them
    about each suggestion is optional (an Edge Function through Resend, also in the README). The Model builder is
    being reworked elsewhere, so its files are as on main apart from the three account lines in its head (the
    header tidy of change 59 is not applied there). New Chrome suite against a stand-in Supabase (18 steps, 1280
    and 390). Couldn't test against the real project: that would make a real account and send real email.
61. **Every page, the account button could be missing (loop round 1):** when signing in finished after the page's
    body had started but before its header was parsed (a slow script above the header, on a slow connection),
    the account button was never added, so there was no way to see who was signed in or to sign out. It is now
    added once the page is all there. New Chrome test: a script held back 1.5 s inside the body, at 1280 and 390.
62. **Every page, the new-password form over a page you could still reach (loop round 2):** opening a reset link
    in a tab that was already signed in showed "Choose a new password" over the page without hiding it, so Tab
    and the page's shortcuts still reached what was behind. The sign-in screen now always hides the page while
    it shows. New Chrome test (an auth event in a signed-in tab), at 1280 and 390.
63. **Every page, the account menu left behind on a resize (loop round 3):** the menu is placed under the account
    button when it opens, so turning a phone or resizing the window left it floating in the old place (on a
    laptop, partly off the screen). It now closes when the window changes size, like other menus. New Chrome test
    at 1280 and 390.
64. **Lessons and Teaching, shared folders missing after a dropped connection (loop round 4):** if the Curated and
    Public folders could not be loaded (no connection), the page said so but never tried again, so they stayed
    missing until a reload. They are now loaded again by themselves when the browser is back online (only after a
    failed load). New Chrome test at 1280 and 390; it fails without the change.
65. **Every page, database refusals shown in database words (loop round 5):** when the database itself said no,
    people saw its own text, such as `duplicate key value violates unique constraint "profiles_username_key"` (a
    username taken by someone else between the page's check and the save) or a check-constraint message for a
    folder over the 2 MB it takes. These now read "That username is taken. Try another." and "That folder is too
    big to send (the limit is about 2 MB). Split it into smaller folders and try again." New Chrome test at 1280 and
    390; it fails without the change. Not done: checking the size on the page before sending, which would save
    uploading a folder that is then refused (rare: it takes hundreds of long slides).
66. **Every page, moderators told "Nothing waiting" when the list failed (loop round 6):** if the Suggestions
    could not be loaded (no connection), the dialog said "Nothing waiting. New suggestions show up here.", so a
    moderator could think there were none. It now says the suggestions couldn't be loaded and why, in the same
    quiet text, and leaves the count on the account button as it was. New Chrome test at 1280 and 390; it fails
    without the change. Seen, for a later round: if accepting a suggested folder puts it in Curated but marking the
    suggestion done then fails, pressing Accept again adds the folder a second time.
67. **Every page, a suggested folder added twice to Curated (loop round 7):** accepting a suggested folder copies it
    into Curated (or Public), then marks the suggestion accepted. If the copy went in but the marking failed (the
    connection dropped), the error showed, and pressing Accept again added a second copy. Now the second press only
    marks it, and the page behind shows the new folder as soon as it is in. New Chrome test at 1280 and 390; it
    fails without the change (two copies). The round-6 test had a timing slip of its own (it could read the
    closing dialog's list); fixed, then 30 runs clean. Left as is: pressing Decline after such a half-done accept
    declines the suggestion but leaves the copy in Curated; the moderator can take it down from the folder.
68. **Lessons and Teaching, "was taken down" when nothing was (loop round 8):** the database's row rules make a
    delete it doesn't allow remove nothing, without an error, so Remove on a shared folder said "… was taken
    down." even then (for example, for someone who stopped being a moderator after the page loaded), and the folder
    came back on the next visit. The page now asks for the rows that were removed and, if there are none, says
    "Nothing was taken down: it may be gone already, or only the person who shared it and moderators can." and
    shows what is there now. Needs no change to supabase/schema.sql (signed-in people can already read shared
    folders). New Chrome test at 1280 and 390; it fails without the change.
69. **Every page, a suggestion "done" that wasn't (loop round 9):** the same quiet refusal as round 68, for the
    moderators' Suggestions: Mark done, Add to … or Decline by someone who stopped being a moderator after the
    page loaded changed nothing in the database, yet the card went away and the count went down. The page now asks
    for the changed row; with none, the card stays, says "This suggestion couldn't be marked: your account may no
    longer be a moderator. Reload the page to see." and can be tried again. No schema change. New Chrome test at
    1280 and 390; it fails without the change. Not fixed: two moderators accepting the same suggested folder at
    the same moment each add a copy (the copy goes in before the suggestion is marked); rare with two moderators.
70. **Individual, Lessons and Teaching, a too-big folder uploaded only to be refused (loop round 10):** the size
    check left for later in entry 65. Before sending a folder to Public or to the moderators, the page now counts
    its size the way the database does (its JSON as Postgres writes it back, with a space after each : and ,) and,
    at 2,000,000 bytes or more, says "That folder is too big to send (the limit is about 2 MB). Split it into
    smaller folders and try again." without sending anything. A folder just under the limit still goes. Entry
    65's Chrome test now also checks that nothing is sent, and that a 1.9 MB folder is accepted; it fails without
    the change (the folder was uploaded first).
    **Merge check after 10 loop rounds:** `git merge-tree` of loop-improvements (59e14b0) against main (f2214d9,
    just fetched) in ~/Developer/hlenlaw.git is clean, with no conflicts. The Model builder still differs from main
    only by the 3 account lines in builder.html's head.
71. **Mock tests, a test lost without a word when the browser won't save (loop round 11):** the test page kept
    going when its storage was full or switched off (rightly), but said nothing, so leaving or reloading lost the
    test and its answers by surprise; the Problemset and Lessons pages already say so. The test page now says,
    once, in its existing notice line: "This browser isn't saving your test (its storage is full or switched off),
    so leaving or reloading the page will lose it." (Not for the form's last choices, which don't matter.) New
    Chrome test (the first for the mock-test page), at 1280 and 390; it fails without the change. Also cleaned up
    after my own tests: 3 headless Chromes and a server left by a crashed test run, and 7 old temporary Chrome
    profiles (about 540 MB) from earlier runs.
72. **Every page, "Can't sign in right now" waited for a click (loop round 12):** opened without a connection, a
    page shows that screen with Try again, and stayed there after the connection came back until someone pressed
    it. It now tries again by itself when the browser is back online (only while that screen shows); if the
    connection is still down, the screen comes back and waits for the next time. New Chrome test at 1280 and 390;
    it fails without the change. Looked at and left: if another tab deletes the folder open here, this page goes
    back to the cards, but Back then needs one extra press (its history entry still names the folder); fixing it
    would mean moving the history from a storage event, which is riskier than the problem.
73. **Tests only: two of the three Chrome suites broken by main's redesign work again (loop round 13):** no site
    change. The lessons suite (16 checks) and the folder-picture suite (9) now pass at 1280 and 390. What had
    changed: the header has Individual and Teaching tabs; a card shows its first letter when it has no emoji or
    picture (hidden from screen readers; the button's label is still the name and count); Rename or delete is in
    the open folder's bar, not on the card; and on hover the card's tools sit over the right half of the picture.
    Three failures looked like site bugs and were checked by hand: Remove image, dragging a card by its picture,
    and the folder bar after Back all work (the suite had been editing the wrong folder and dragging too soon).
    Not done: the by-type suite tests the old "squares" view (#folder-sections), which main's expanded by-type
    layout removed; it needs rewriting for the new layout, not patching. (These suites live with my other test
    scripts, outside the repository, like all the Chrome suites in this log.)
74. **Website build, one damaged render stopped the whole site (loop round 14):** when the build unpacked a
    lecture's render (its .tar from the release), a file cut short on the way, a damaged manifest.json or one of
    the wrong shape crashed the publish step, so no part of the website was updated. Each render is now unpacked
    and checked on its own; one that can't be read is warned about ("render unreadable"), nothing of it is left
    half unpacked, it shows as waiting, and it renders again on the next run, as a missing render already did.
    The rest of the site is built as usual. A .tar holding unexpected files is still refused outright. New build
    test (four kinds of damage) in test_site.py; it fails without the change. Checked: build tests (34), problem
    checks, and the player, lessons, lesson-problem and Teacher page Chrome suites at 1280 and 390.
75. **Every page, back at "Create your account" after signing up (loop round 15):** this browser only remembered
    that it has an account after a sign-in, so someone who had signed up and not yet confirmed the email came
    back to the sign-up form and had to find Sign in. It now remembers as soon as the confirmation email is sent,
    so coming back starts at Sign in (which says to confirm the email first, if that's still to do). A browser
    that never made an account still starts at sign-up. New Chrome test at 1280 and 390; it fails without the
    change.
76. **Website build, one damaged result file stopped the whole site (loop round 16):** each render job leaves a
    small result file; one cut short, or not a result at all, crashed the publish step, so no part of the
    website was updated. It is now left out with a warning ("… left out: this run's result for it could not be
    read"): that render isn't counted, the lecture shows as waiting and renders again on the next run, and the
    rest of the site is built. New build test (three kinds of damage) in test_site.py; it fails without the
    change. Checked: build tests (35), problem checks, and the player, lessons and Teacher page Chrome suites at
    1280 and 390.
77. **Tests only: a new by-type suite for main's folder layout (loop round 17):** no site change. The old suite
    tested the "squares" view that main removed (see 73); it is replaced by one for the layout main has now: each
    type that has items under its name and count, in the fixed order (Manim, YouTube, Recordings, Web pages,
    Problems, Slides); "One list" in the folder's own order; Next and Previous (arrow keys) following what is
    shown and stopping at the end; the choice kept after a reload; an empty folder's message; and in Developer
    mode a + per type that opens the item dialog with that type chosen. 6 checks, passing at 1280 and 390, 6 runs
    clean. Also looked at this round and found sound: the Lectures page with a missing or garbled lecture name,
    the build's handling of GitHub release errors (it stops with a clear message, on purpose), and the optional
    moderator-email function in supabase/functions.
78. **Problemset, a solved or tried mark lost without a word when the browser won't save (loop round 18):** a
    right answer, a wrong one, or "Yes" / "Not quite" after the model answer marks the problem, but with storage
    full or switched off the mark was dropped silently and the problem showed as new next time. progress.set()
    in problemset/problems.js now says whether it saved, and when it didn't the card's own note gets one more
    sentence: "This browser isn't saving your progress (its storage is full or switched off), so this won't be
    remembered." No new element: it is the note already under the answer. New Chrome check (3 checks, fails on
    the old code, passes at 1280 and 390). Not changed: "Show the answer" also records "shown", and that is still
    dropped quietly, as it has no note of its own to put the sentence in; the mock tests already warn through
    their own notice. Also found sound this round: the Problemset with bad addresses (?p= unknown, garbled or
    "toString", ?folder= unknown, HTML in ?topic=, out-of-range filters, a garbled test link). The old
    round_smoke Chrome check is out of date (it expects the 94 problems of Round 2; the bank has 143 now) and was
    left as it is.
79. **Website build, a draft or check crashed on a scenes_excluded that wasn't a list of reasons (loop round 19):**
    meta.json's "scenes_excluded" (the scenes left out, each with why, as tools/smoke.py writes it) was read
    without a type check. As a number it stopped a Draft or Check that named a scene with a Python error and no
    message, and as text its letters counted as scene names (SCENES=O passed the check, then failed at render).
    It is now checked with the other meta.json values: anything but {"Scene": "why"} (or nothing) makes the
    lecture a "Problem" with the sentence '"scenes_excluded" must be the scenes left out, each with why, like
    {"Outro": "it crashes"}, not ...', the same as a wrong "requires", and the rest of the site is still built.
    Neither lecture uses scenes_excluded today, so nothing changes for them. Tests: three more wrong-type cases,
    and a draft of a left-out scene (still allowed) and of a bad one (refused with the message); they fail on the
    old code. Not changed: the desktop app's library (manim-teaching/app/library.py) reads the same value with
    dict(), which also fails on a wrong type; that is the app's code, not the website's.
80. **Teacher page, a wrong file was read in full before being refused (loop round 20):** dropping or choosing a
    file that isn't .py (a video, say) read the whole file into memory first and only then said "Choose a Python
    (.py) file.", which for a large video takes a while or can stall the tab. The name is now checked before
    the file is read; the message is the same, and a .py file (in any case) is read as before. New Chrome check
    (2 checks, fails on the old code, passes at 1280 and 390); the Teacher suite (29) passes at both widths.
    Merge check (round 20): loop-improvements (16a7b4f) merge-trees cleanly onto main (f2214d9, unchanged
    since round 10), no conflicts. The first fetch from GitHub was cut off ("Connection reset by peer"); the
    second worked.
81. **Lessons, Individual and Teaching, a folder picture that can't be one was only refused at Save (loop round
    21):** choosing a file that isn't an image (or is over 25 MB) for a folder showed a broken preview, and the
    reason came only when Save was pressed. It is now said when the file is chosen, in the dialog's own error
    line, with the same words; the choice is cleared and the preview goes back to the folder's own picture (or
    none), so Save keeps what was there. Choosing a second picture also let the first preview's address go
    (it was kept until the page closed). The checks are one function, used at choosing and at Save. The
    folder-picture Chrome suite has 10 checks now (fails on the old code, passes at 1280 and 390).
    Test note: in round 18 a test loop that crashed left 12 headless browsers running, and later runs on their
    ports joined those browsers, with their old cached files, instead of fresh ones. That is how this round's
    suite first failed. They were stopped and their profiles (2.1 GB) removed; the test driver now refuses a
    port that already has a browser. Every suite that could have joined one since round 18 was run again on
    fresh browsers against the current code: folder pictures 10, folders 21, theme 6, progress storage 3, mock
    test storage 2, lesson problems 12 and the page sweep (no sideways scroll, clean console), all passing at
    1280 and 390. The "fails on the old code" checks of rounds 18 to 20 ran before then and stand.
82. **Lessons, Individual and Teaching, a Recording took its title from a file that isn't a video (loop round
    22):** choosing, say, a .txt for a Recording filled in the item's title from its name, and the reason it
    can't be used came only at Save. It is now said when the file is chosen ("Choose a video file, such as an
    .mp4.", the same words as at Save, which still checks), the choice is cleared and the title left alone. A
    video still fills in an empty title and leaves a typed one. The check is one function for both. New Chrome
    check, the first for Recording uploads (3 checks: the refusal, the title, and that Save keeps the item and
    its recording in the browser's database); it fails on the old code and passes at 1280 and 390.
83. **Study materials, a link change the browser wouldn't keep looked saved (loop round 23):** with storage full,
    adding, editing or deleting a link closed the dialog and showed the change, with only a passing "Could not
    save" notice, and a reload brought the old list back. Now, as in the folder and item dialogs, the change is
    undone and the dialog stays open with "Could not save your changes in this browser." in its error line, so
    what shows is what is saved and Save can simply be pressed again (no second copy is made). With storage
    blocked from the start, changes still hold for the visit, as everywhere. New Chrome check, the first for
    Study materials (3 checks: adding after the last link of its category, editing in place and into another
    category, deleting, and each of those undone when storage is full); fails on the old code, passes at 1280
    and 390. Not changed: the Workspace name and the ↑/↓ and drag reordering still only show the passing
    notice when the save fails; for a reorder the order on screen and the saved one then differ until reload.
84. **Lessons and Study materials, a move the browser wouldn't keep stayed on screen (loop round 24):** with
    storage full, moving a folder (← →), an item (↑ ↓) or a link (↑ ↓), or dragging one, showed the new order
    while the saved one stayed old, so a reload changed the order back. The move is now put back when it can't
    be saved, so the order on screen is the saved one; the passing notice ("Could not save: this browser's
    storage is full or blocked.") still says why. Dragging goes through the same two functions as the buttons.
    With storage blocked from the start, moves hold for the visit, as everything does then. New Chrome check
    (3 checks: a folder, an item and a link, each put back when storage is full and moved once there is room);
    fails on the old code, passes at 1280 and 390. Not changed: the Workspace name still only gets the notice.
85. **Lessons, a new Workspace name the browser wouldn't keep looked saved (loop round 25):** with storage full,
    "Save name" closed the Workspace dialog and showed the new name in the header and the tab title, and a
    reload brought the old one back. As in the other dialogs, the name is now put back and the dialog stays
    open with "Could not save your changes in this browser."; pressing Save name again once there is room
    works. This was the last Lessons change that ignored a failed save (see 83 and 84). One more check in the
    storage suite (4 now); it fails on the old code and passes at 1280 and 390.
86. **Teacher page, GitHub's own failures read like a vague refusal (loop round 26):** when GitHub itself
    failed (500, 502, 503, 504) the page said "GitHub said: Server Error" or "GitHub answered with an error
    (502).", which doesn't say whose fault it is or what to do. It now says "GitHub is having trouble right now
    (error 502). Try again in a few minutes." (lectures/github.js, so also for the lesson problems a teacher
    adds from the Lessons tab). It doesn't say nothing was changed, as a commit can go through even when GitHub
    answers 502. New test .github/lectures/test_github.mjs (node, no network: fetch is stood in for), the
    first for these messages: a rejected token, the hourly and the slow-down limits with their waits, a token
    without the right, not found, other errors, GitHub's own failures, no connection, a Wi-Fi sign-in page in
    GitHub's place, and a good answer; 14 checks, failing on the old code at the 500 case. Like
    test_lecture_file.mjs it isn't run by the workflow; it can be added to it later.
87. **Problemset, "Show the answer" still lost its mark without a word (loop round 27):** round 18 (entry 78)
    left this one: showing the answer records the problem as "answer seen", and with storage full that was
    dropped quietly. The card's note now gets the same sentence as the other marks ("This browser isn't saving
    your progress ..."), once, after whatever the note said already (a wrong answer's "Not right yet", say);
    nothing is added when it is kept. The progress Chrome check has 4 checks now; it fails on the old code and
    passes at 1280 and 390.
88. **Every page, Decline after a half-done accept left the folder in Curated (loop round 28):** entry 67 left
    this: when Accept copied a suggested folder in but couldn't mark the suggestion (the connection dropped),
    pressing Decline declined it and left the copy in Curated (or Public) until someone took it down. The copy's
    id is now kept when it goes in, and Decline first takes that copy down, then declines; if it is gone already
    that is fine, and if taking it down fails the error shows and nothing is marked, so Decline or Accept can be
    pressed again. The page behind drops the folder at once. The accept-retry Chrome check has 3 checks now
    (fails on the old code: the copy stays), and the test's stand-in for Supabase returns the rows an insert
    wrote, as the real one does when asked. All the account suites pass at 1280 and 390. Still open from 67:
    two moderators accepting the same suggestion at the same moment each add a copy (it needs the database to
    refuse the second, see 69).
89. **Tests only: the Problemset's rounds suite works again (loop round 29):** no site change. The broad
    Problemset Chrome check (All problems, the round filter and an odd round in the address, a problem page's
    round and title, a class folder, a Round 2 mock test and its remembered round, the editor) had stopped at
    its first step since the bank grew: it expected Round 2's 94 problems numbered 1061 to 1094, and the bank has
    143 now, Round 2 being 1110 to 1143. It now takes every count, number and folder from the site's own
    bank.json, so new problems don't break it; it reads only the table's body for the numbers (the header's "#"
    has the same class), and it now fails, not only prints, on a console error or sideways scrolling. 6 checks,
    passing twice at 1280 and 390. Also looked at and found sound this round: the Lectures page with its list
    missing, damaged or offline; a mock-test link with unknown problems, a bad or out-of-range time and a long
    title; the sign-up checks against the database's own; and the build's reading of a damaged
    problemset/folders.json. Noted, not changed: on the Problemset, a folder change the browser won't keep is
    said plainly ("This browser would not save the change") but stays on screen until a reload, where the
    Lessons tab now puts it back (83 to 85); doing the same there touches every Problemset change.
90. **The current tab comes back into view when the window changes width (loop round 30):** on a narrow window
    the header tabs scroll sideways, and on load the page scrolls them so the current tab isn't under the fade
    at the right. Turning a phone or narrowing a desktop window after the page had loaded left it there (on the
    Problemset at 390 wide the tabs stayed at the start, the current tab hidden). js/nav.js now does the same
    scrolling again when the header gets narrower or wider; a change of height only (a phone's address bar
    sliding away) still just updates the fades, so tabs scrolled by hand stay where they are. New Chrome check
    (6 checks: narrowing from 1280 to 390 on several pages, a height-only change, the fades), failing on the old
    code. The build tests, the lecture-file and GitHub checks, and the theme, accounts, account menu, race,
    Model builder, Lessons, Problemset rounds, Teacher page and sideways-scroll and console suites pass at 1280
    and 390. Every-10-rounds merge check: loop-improvements (674d69f) still merge-trees cleanly onto main
    (f2214d9, unchanged since round 20); no conflicts.
91. **The Problemset no longer says "Added" or "Saved" over the warning that nothing was kept (loop round 31):**
    when the browser wouldn't store a change to your folders or problems (storage full or switched off), the
    page showed "This browser would not save the change" and at once covered it with the plain message:
    "Added to “Mine”.", "Took … out of this folder.", "Deleted …", or "Saved “…” in this browser." for a problem
    that wasn't saved; deleting a folder from its own page lost the warning entirely. Those messages now carry
    the warning (and are shown as a problem), and a problem written but not kept says "“…” is on this page, but
    this browser would not save the change (…)". A teacher's publish or delete on GitHub that changes nothing
    in this browser keeps its plain message. New Chrome check (4 checks: add to a folder and to a new folder,
    take out, delete a folder, write a problem, each with storage full, then with storage working), failing on
    the old code. The build tests, the lecture-file, GitHub and problem checks, and the progress, storage,
    lesson-problem, theme, header-tab, Problemset rounds and sideways-scroll and console suites pass at 1280
    and 390. Not fixed:
    - Two older broad Problemset suites (the Problemset and mock-test suite, and the Lessons tab's practice
      list) stop at their first checks since the bank grew from 60 problems and 3 class folders to 143 and
      many more, as the rounds suite did (89); they test nothing until rewritten to read the bank.
    - At 390 wide in Edit mode, a folder of yours holding both a bank problem and one of your own problems is
      9px wider than the window (its tools column, "↑↓ Edit Remove", is 148px), so the page scrolls sideways a
      little. Fixing it changes the table's layout (letting the tools wrap, or a narrower column), so it is
      left for a layout change.
92. **Lesson items and their practice problems work with storage blocked, as the rest of the Lessons tab does (loop
    round 32):** when the browser blocks storage from the start, the tab says "changes won't be kept" and lets every
    change hold for the visit: folders, materials, the workspace's name, reordering, deleting. Two places missed
    that rule and refused instead. The item dialog said "Could not save your changes in this browser." for every
    item (a slide, a YouTube video, a web page, a lecture, a problem), so nothing could be added or changed at all,
    and a Manim lesson's "Add problems" and "Remove" said "This browser would not save the change". Both now hold
    for the visit. An item with a new upload is still refused when storage is blocked, as before: its recording
    would stay in the browser's file storage with no item to use it, as unused recordings are only cleared after a
    reset or an import. When storage works but a save fails (full), both are still refused and undone. New Chrome
    check (4 checks: a lecture lesson added, a problem added and removed with storage blocked, an upload refused
    with nothing left stored, a problem refused with storage full and then kept), failing on the old code; with only
    the item fix it fails at adding the problem. Not fixed: a lesson keeps at most 100 added problems and drops the
    rest without a word ("Added 10 problems" when only 5 fit); 100 is more than the lesson list is meant for, so it
    is left.
93. **The build no longer publishes a lecture the player can't play (loop round 33):** before putting a render on
    the website, the build checks its manifest.json and sends a damaged one back to be rendered again. It let three
    shapes through that the player can't use: no slides, no qualities, or a quality without the folder of its clips.
    Such a lecture appeared in the list, and its player (checked in Chrome) stopped on a script error with nothing
    to play (no slides, no qualities) or said "This slide could not be loaded. Check the connection and try again."
    for every slide (no folder), which blames the connection. A render always has at least one slide and one
    quality, each with its folder, so these are now treated as damaged, like a manifest that isn't JSON: the lecture
    waits for a new render and the rest of the site is built. The build test for damaged renders has the three new
    cases (failing on the old build) and builds each from a good manifest. The build tests, the lecture-file, GitHub
    and problem checks, and the player, Teacher page, Lessons and sideways-scroll and console suites pass at 1280
    and 390. Also looked at and found sound this round: every page with the browser's storage blocked (each shows
    the same content as with it working, the console stays clean, and the Lessons tab says changes won't be kept),
    and the Teacher page's sign-in and refresh when GitHub fails.
94. **The Problemset's list from a link shows each problem once and says what it left out (loop round 34):** a list
    given in the address (?set=…&title=…, which the Lessons tab's practice problems and the mock test's results link
    to) showed a problem twice if the link named it twice, and silently dropped problems taken out of the bank since
    the link was made, while the test page, given the same link, takes each problem once and says how many were left
    out. The list now does the same: each problem once (and once in its "Test yourself" link), and below the table,
    in the same quiet line the page uses when none are left, "One problem of this list is no longer in the bank and
    is left out." (or how many). New Chrome check (3 checks), failing on the old code. The build tests, the
    lecture-file, GitHub and problem checks, and the Problemset storage, progress, rounds, lesson-problem, theme,
    header-tab and sideways-scroll and console suites pass at 1280 and 390.
95. **No 404 in the console for a link to a lecture that isn't on the website (loop round 35):** the Problemset's
    page for a lecture's problems (?lecture=<name>) asked for the lecture's manifest before looking the lecture up,
    so a link to one that isn't there (taken off the website, mistyped, or ?lecture= left empty) put "Failed to load
    resource: 404" in the console, though the page said the right thing ("There is no such lecture on the
    website."). It now asks only for a lecture in the website's list. New Chrome check (2 checks: three such links
    with a clean console, and a real lecture still titling its sections from its manifest), failing on the old code.
    The build tests, the lecture-file, GitHub and problem checks, and the Problemset storage, progress, rounds,
    list-from-a-link, lesson-problem, theme, header-tab and sideways-scroll and console suites pass at 1280 and 390.
    Also tried, and found sound: odd addresses on every Problemset view, the mock-test page and the player (a
    problem, folder or round that doesn't exist, a slide past the end or below 1). Left: the player's own page for a
    lecture that isn't there still shows a 404 in the console, as that is how it finds out (asking the list first
    would slow every lecture's start).
96. **Tests only: the two broad Problemset suites work again (loop round 36):** no site change. The Problemset and
    mock-test suite (42 checks: folders, answering, hints, progress, own problems and folders, the player's links,
    mock tests by number, by time and by lecture, finishing, timing out, saving in the background, the Teacher
    page's problem panel, class folders, publishing problems to the bank with their numbers, and damaged saved data)
    and the Lessons tab's practice-list suite (9 checks), noted in 91 as stopping at their first check since the
    bank grew, now take the class folders, the counts, the last problem number and a topic with no hardest-level
    problem from the site's own bank.json, so new problems and folders don't break them. Both pass at 1280 and 390
    on the current code, which also checks round 31's change on the paths it hadn't been tried on (a teacher
    publishing a problem with storage working).
97. **A lesson no longer says it added problems it couldn't keep (loop round 37):** a Manim lesson keeps up to 100
    practice problems of its own (beside its lecture's), and "Add problems" past that kept the first ones and
    dropped the rest while saying "Added 10 problems to this lesson." (noted in 92). Adding more than fit is now
    refused in the dialog, with what to do: "A lesson keeps up to 100 problems of its own; untick 1 problem or take
    some out of the lesson first.", and nothing changes; up to the limit they are all added and kept. The limit is
    now one setting in js/app.js that the practice list reads. New Chrome check (2 checks: 3 more than fit refused,
    2 that fit added), failing on the old code. The build tests, the lecture-file, GitHub and problem checks, and
    the Lessons, the three practice-list (broad, storage blocked, this one), lesson-problem, folders, item types,
    recordings, materials, storage, folder picture, theme, accounts, refusals, password-reset and header-tab suites
    and the sideways-scroll and console check pass at 1280 and 390.
98. **A lecture's sections get their titles back after the website fails once (loop round 38):** the Problemset (a
    lecture's problems, a problem's "In lectures", the Teacher panel's section choice) and the Lessons tab's
    practice list read a lecture's manifest for its section titles, each with its own copy of the same code. Both
    asked again after a lost connection, but an error from the website (500, 503) was kept as "no manifest" until a
    reload, so the sections stayed "After section 6" with no "Watch this part" link. The one copy is now in
    problemset/problems.js, used by both, and asks again after such an error too; a lecture without a manifest (404)
    or with a damaged one is still not asked twice. New Chrome check (2 checks: an error 503, then a lost
    connection, each followed by the titles coming back on the next page drawn), failing on the old code at the 503.
    The build tests, the lecture-file, GitHub and problem checks, and the Problemset (the broad suite and its
    storage, progress, rounds, list-from-a-link and lecture-page checks), mock test storage, the three practice-list
    suites, lesson-problem, Lessons, theme, header-tab and sideways-scroll and console suites pass at 1280 and 390.
    Left: the mock test's results read the manifests on their own, once, to link each topic to the section that
    teaches it; after a failure there they link to the lecture's start.
99. **A mock test's results get their section links after the website fails once (loop round 39):** the results link
    each weak topic to the lecture section that teaches it ("Watch “Closed form”"), from the lecture's manifest.
    They read the manifests with their own copy of the code, once a page, so after a failure (offline, an error 503)
    every such link went to the lecture's start until a reload (left in 98). They now use the shared code from 98
    and ask again for the manifests not had yet whenever the results are drawn again (marking a written answer,
    coming back to them), so the links point to the sections once the website answers. New Chrome check (2 checks:
    "Watch the lecture" while the website fails, then the section after marking an answer), failing on the old code.
    The build tests, the lecture-file, GitHub and problem checks, and the Problemset and mock-test suite (42), the
    manifest, lecture-page, list-from-a-link, storage, progress, rounds, lesson-problem, practice-list, Lessons,
    theme, header-tab and sideways-scroll and console suites pass at 1280 and 390.
100. **A new version of a lecture keeps its practice problems (loop round 40):** uploading a lecture over one
    already on the site (Teacher page, "Replace and render") wrote a new meta.json from the file and the form, so
    the practice problems attached to it from the Teacher page, the Problemset or Lessons were dropped without a
    word, from the player's "Practise this part" and the Problemset's list for the lecture. The page now reads the
    lecture's meta.json on GitHub just before such an upload (so problems attached since the page was opened count
    too) and keeps its "problems" list; everything else comes from the new version, as before. An exported lecture
    that brings its own list keeps it only for a new lecture, or over one with no list. The question before
    replacing now ends "its practice problems stay." If GitHub can't be reached for that read, the upload stops with
    "Could not reach GitHub. Check the internet connection." and nothing is committed. New lecture-file checks (in
    test_lecture_file.mjs) and a new Chrome check (2 checks: a replacing upload after a problem was attached on
    GitHub, a new lecture, and a dropped connection), each failing on the old code. The build tests, the
    lecture-file, GitHub and problem checks, and the Teacher page (29), file-pick, player, Lessons, sideways-scroll
    and console and blocked-storage suites pass at 1280 and 390. Not changed: a problem pinned to a section keeps
    its section number, so if the new version has different sections it may sit after another one; the Teacher
    page's Problems shows that and lets it be moved. Every-10-rounds merge check: loop-improvements still
    merge-trees cleanly onto main (f2214d9, unchanged since round 30), with no conflicts.
101. **Teacher page, a remembered sign-in the browser wouldn't keep (loop round 41):** with "Remember on this
    computer" ticked and this browser's storage full, the sign-in was kept nowhere and nothing said so: a reload or
    the next visit started signed out, and the Problemset and Lessons tabs (which use the Teacher page's sign-in to
    attach problems) couldn't find it. It is now kept for the tab instead, so reloading and the other tabs in it
    still work, and the message line under the sign-in says "This browser could not remember the sign-in on this
    computer (its storage is full or switched off), so it lasts until this tab is closed." With storage switched off
    altogether it says the sign-in lasts until the page is reloaded or left. A sign-in kept as asked says nothing,
    as before. The repository and test-server address fall back the same way. New Chrome check (3 checks: kept as
    asked, storage full with a reload and the Problemset finding the sign-in, nothing kept), failing on the old
    code. The build tests, the lecture-file, GitHub and problem checks, and the Teacher page (29), upload (round
    40), file-pick, player, Lessons, sideways-scroll and console and blocked-storage suites pass at 1280 and 390.
102. **A damaged list of lectures no longer stops the Problemset (loop round 42):** the Problemset, the mock tests
    and a lesson's practice problems read the website's list of lectures (lectures/rendered/index.json) with one
    shared function that used it as it came. A list that is still JSON but not a list, or has entries without a
    name, left the Problemset blank ("lectures.filter is not a function" in the console). The shared function now
    tidies it as the Lessons tab's own copy already did: anything but a list counts as no lectures, an entry needs a
    proper folder name, a missing title becomes the folder name, and a lecture's problems are kept only when they
    name a problem (a section that isn't a whole number counts as the whole lecture). A good list reads as before.
    New Chrome check (3 checks: a list that is an object, one that is a text, and one with odd entries, each opening
    the Problemset, a lecture's list, the mock-test form and a lesson's practice problems with a clean console),
    failing on the old code. The build tests, the lecture-file, GitHub and problem checks, and the Problemset and
    mock-test suite (42), the practice-list (9), results, manifest, lecture-page, list-from-a-link, storage,
    progress, lesson-problem, Lessons, theme, header-tab, rounds, blocked-storage and sideways-scroll and console
    suites pass at 1280 and 390. Not fixed: once in the full run, the progress suite at 390 stopped at its last
    check with a console line it didn't print; it then passed ten times in a row (three of them beside the
    Problemset suite), and now prints that line if it happens again.
103. **A damaged list of lectures no longer stops the Lectures page or the player (loop round 43):** the same list
    as round 42 (lectures/rendered/index.json) is read by the Lectures page for its cards and by the player for a
    lecture's practice problems and its link to the code. Used as it came, a list that wasn't one stopped every
    lecture's player ("index.find is not a function"; the page stayed on its header), and an entry that wasn't an
    object stopped the cards. Both now tidy it as the other tabs do: anything but a list counts as no lectures, an
    entry needs a proper folder name, and on a card a missing title becomes the folder name while a wrong author,
    slide count, length, description or picture is left out instead of showing "undefined". In the player, a
    practice problem must name a problem, and the code link must be a web address (a "javascript:" one is not
    linked). A good list shows as before. New Chrome check (4 checks: a list that is an object, a text, odd entries,
    and a good list), failing on the old code. The build tests, the lecture-file, GitHub and problem checks, and the
    player (17), file-pick, Lessons, damaged-list (round 42), theme, header-tab, blocked-storage and sideways-scroll
    and console suites pass at 1280 and 390. Seen once while testing the old code: the Google Fonts stylesheet timed
    out on this machine's connection and was logged in the console; that is outside the site and is likely what
    round 42's one unexplained console line was.
104. **Tests only: the build's tidying of a lecture's practice problems (loop round 44):** no site change. meta.json
    is edited by hand as well as by the website, and the build already tidies its "problems" list (a section that is
    true or false, negative, a fraction or a text counts as the whole lecture; an entry that names no problem is
    left out and reported; a "problems" that isn't a list gives none and is reported), but no build test covered it.
    New build test (test_site.py, now 36): all of those cases, the four warnings, and the not-a-list warning; it
    fails if the true-or-false check is taken out. Also checked this round and found sound: the website only
    publishes a manifest that has a list of sections (round 33), so the pages that read one can rely on it; new
    folders and problems always get a valid id, even from a name with no letters. The build tests, the lecture-file,
    GitHub and problem checks, and the sideways-scroll and console suite pass at 1280 and 390.
105. **Teacher page, a double click on Render again rendered the lecture twice (loop round 45):** the button stayed
    live while the page asked GitHub to start the render, so a double click sent two requests; the workflow queues
    the second behind the first, so the same lecture was rendered twice, at the cost of the Actions minutes of a
    whole render. The button is now off while GitHub is asked, and works again if it can't be reached (with the
    usual "Could not reach GitHub. Check the internet connection."). It is not kept off while the lecture renders:
    if GitHub never starts the run (Actions switched off, say), the page keeps that lecture at "Rendering…" with no
    Close, even after a reload, and Render again would then never come back. New Chrome check (2 checks: a double
    click asks once, and the button after a dropped connection), failing on the old code. The build tests, the
    lecture-file, GitHub and problem checks, and the Teacher page (29), upload (40), sign-in (41), file-pick,
    player, Lessons, blocked-storage and sideways-scroll and console suites pass at 1280 and 390. Not fixed, for
    later rounds: that stuck "Rendering…" when GitHub never starts the run (the run box says so after 1½ minutes but
    can't be closed), and Delete, which also stays live while its commit is made (its question comes first, so it
    takes a second confirmed click).
106. **Teacher page, a render GitHub never starts can be closed (loop round 46):** the box that follows a run (after
    an upload, a Save or Render again) only offered Close once the run had ended. When GitHub never started it
    (Actions switched off, say) or kept failing to answer about it, the box said so ("has not started the render
    after 1½ minutes", "… Trying again…") but stayed for good, asking GitHub every few seconds, also after a reload.
    Close now shows in those two cases too, with the same button; it stops the asking, forgets the run for the tab,
    and the lecture's row no longer says "Rendering…". A run that is going still has no Close until it ends, as
    before. New Chrome check (3 checks: a run never started, closed after the 1½ minutes and not followed again
    after a reload; a run GitHub can't be asked about; a normal run), failing on the old code. The build tests, the
    lecture-file, GitHub and problem checks, and the Teacher page (29), upload (40), sign-in (41), double-click
    (45), file-pick, player, Lessons, blocked-storage and sideways-scroll and console suites pass at 1280 and 390. A
    correction to entry 105: after a reload the row went back to its usual state; it was the run box that stayed,
    not "Rendering…". Still open from 105: Delete stays live while its commit is made.
107. **Teacher page, Delete asked again while it was deleting (loop round 47):** after "Delete …?" was answered, the
    button stayed live while the commit was made, so a second click asked again and, if confirmed, sent a second
    delete. It is now off from the answer until the commit is made (the row then goes) and works again if the commit
    fails (with the usual "Could not reach GitHub. Check the internet connection."). This was the last item left
    open in 105. New Chrome check (2 checks: two clicks ask once and make one commit; a dropped connection), failing
    on the old code (it asked twice). The build tests, the lecture-file, GitHub and problem checks, and the Teacher
    page (29), upload (40), sign-in (41), double-click (45), stuck-run (46), file-pick, player, Lessons,
    blocked-storage and sideways-scroll and console suites pass at 1280 and 390.
108. **Teacher page, Export packed the lecture as the page last read it (loop round 48):** "Download as one .py
    file" (a lecture's Details) took the list of files from the last Refresh and the lecture's details from then
    too, so a change made on GitHub since (a new title, a new file, problems attached from the Problemset or
    Lessons) was missing or out of date in the download, and a file changed since came in its old version. Export
    now reads the lecture from GitHub when it is pressed ("Reading the lecture from GitHub…", then the file count as
    before), its support packages too. If GitHub can't be reached it says so and the button works again. New Chrome
    check (2 checks: a new title, file and problem list made on GitHub after the page opened are all in the export;
    a dropped connection), failing on the old code. The build tests, the lecture-file, GitHub and problem checks,
    and the Teacher page (29, with the export the desktop app imports), upload (40), sign-in (41), double-click
    (45), stuck-run (46), double-delete (47), file-pick, player, Lessons, blocked-storage and sideways-scroll and
    console suites pass at 1280 and 390.
109. **Teacher page, Problems could take out problems attached since the page was opened (loop round 49):** the
    Problems editor started from the list read at the last Refresh, and Save wrote that list back, so a problem
    attached in the meantime from the Problemset or Lessons tab (or by another teacher) was taken out of the lecture
    without a word. Problems now opens with the list on GitHub at that moment, and Save checks it again: if it has
    changed while the editor was open, nothing is saved and the page says "This lecture’s problems were changed on
    GitHub since you opened them (…), so yours were not saved. Press Cancel, then open Problems again to see the new
    list." If GitHub can't be reached when Problems opens, it says so. New Chrome check (3 checks: a problem
    attached on GitHub after the page opened is shown and kept by Save; a change made while the editor is open is
    not saved over; a dropped connection), failing on the old code. The build tests, the lecture-file, GitHub and
    problem checks, and the Teacher page (29), upload (40), sign-in (41), double-click (45), stuck-run (46),
    double-delete (47), export (48), file-pick, player, Lessons, blocked-storage and sideways-scroll and console
    suites pass at 1280 and 390. In the full run, three suites at 1280 (file-pick, Lessons and blocked-storage)
    failed once with "tailwind is not defined", the styling script the pages load from the internet not arriving;
    none of them touches the changed code, and all three passed when run again. Not fixed: Edit has the same
    weakness for a lecture's title, author, description, quality and "on the website": it starts from the last
    Refresh and saves those fields, so a title changed on GitHub since would be put back.
110. **The loop stopped here, after round 49 (as asked):** no site change. Final merge check: main is now be11449
    (pull request #16 brought small-improvements in, up to 5578d48), and loop-improvements (94e088f, rounds 1–49 on
    top of 5578d48) merge-trees cleanly onto it, with no conflicts. Still open, for later: Edit on the Teacher page
    starting from the last Refresh (109); Back needing an extra press after another tab deletes the open folder; two
    moderators accepting the same suggestion each adding a copy; the 390-wide Edit-mode folder that is 9px too wide
    (91); test_lecture_file.mjs and test_github.mjs not yet run by the workflow.
111. **Signed in, every page was slow to appear (asked for after the loop):** each page stayed hidden until Supabase
    had answered for the profile and then, separately, for whether the account is a moderator, about two round trips
    (0.6 to 2 s) on every page and tab switch; the Lessons pages then fetched the shared folders twice in a row, and
    a moderator's badge fetched every open suggestion with its folder. Fixed on small-improvements (73b6230) and
    merged here: the browser remembers the profile it last saw (prep.account.me, cleared on sign-out), so a page
    shows as soon as the session is found (about 50 ms instead of 650 ms with 300 ms requests); the two checks run
    together and their answer wins (renamed, no longer a moderator, profile gone); a lost connection then keeps the
    page; the badge asks only for ids; the shared folders load once; whenBody keeps its order. Also removed
    refreshCount, no longer used. Tests: account_cache_test (new, 8 steps, fails on the old code), accounts_test
    (its offline step now checks both cases), and a probe with the real supabase-js. Not fixed: pages still wait for
    the supabase-js library and Tailwind's CDN on a first visit.
112. **Accounts are optional (asked for):** pages show at once for everyone, with a round Sign in button (a person
    outline) where the initials go once signed in; the sign-in screen opens from it, and Continue without an account
    or Escape goes back (a new password from a reset link is still asked for). Signing out returns to the page.
    Without an account the shared folders show and Suggest a lesson / Suggest a change / Suggest to Curated go
    anonymously (the dialog and the thank-you say so); + Public asks to sign in first. Moderators see “Anonymous (no
    account)”; accepting an anonymous folder puts it in under the moderator. supabase/schema.sql: everyone reads
    shared_folders; suggestions.author may be null; anon may insert suggestions, which get no author whatever they
    send; at most 30 anonymous suggestions an hour in all (a clear message past that). notify-moderators handles
    anonymous ones. Tests: anon_test (new, 9 steps, fails on the old code), the schema on PGlite (over the old one,
    twice, and fresh), accounts_test, account_cache_test and known_test updated. Needs: schema.sql run again in
    Supabase.
113. **Settings in the account menu (asked for):** Profile (full name, username, role), Email (a link to the new
    address; the current password first) and Password (the current one first). A new username shows on folders
    shared before (a trigger in schema.sql), and only those three profile columns can be changed. Also fixed: in a
    moderator's Suggestions, a suggested folder's items showed as “[object HTMLLIElement],…”: account.js's el()
    didn't take lists. Tests: settings_test (new, 6 steps), schema checks for the profile rules. Not added: deleting
    an account (it needs a database function that removes the auth user; logged as an idea).
114. **Problemset and Lectures went missing on the live site (asked about):** not the code. Each push to main runs
    two deployments: the Lectures workflow (the built site, with problems/bank.json and the rendered lectures) and
    GitHub's own “pages build and deployment” (the branch as it is, without them). On 22 Dec at 16:44 the second
    finished last and replaced the first. Fix, in the repository's settings: Pages → Source → GitHub Actions, then
    run the Lectures workflow on main again.
115. **Choosing the part of a folder's picture that shows (asked for):** a picked picture shows in a band the shape of
    the card's (3 : 1). Drag it, or use the arrow keys (Shift for bigger steps), to choose what shows, and zoom with
    the slider, the wheel or + and −. It can't be moved or zoomed out past its edges, so the band is always covered.
    Save keeps only that part, at most 720 × 240 and never larger than the original. A folder's own picture left
    untouched is kept exactly as it was, including older ones that aren't 3 : 1. Tests: crop_test (new, 8 steps),
    folder_pic_test changed for the 720 × 240 size. accounts_test and anon_test no longer pass on main: they put
    items in the Individual tab before signing in, which PR #21 changed on purpose (each account's own, starting
    empty). They fail the same way without this change, and need updating.
116. **The whole picture first, then zoom and move (asked for):** a chosen picture now shows whole, with the part for
    the card in a 3 : 1 box and the rest dimmed. Drag the box, press elsewhere to bring it there, or drag a corner
    to make it bigger or smaller (the opposite corner stays; at most the widest part, at least a quarter of it).
    Arrow keys move it and + and − resize it. “Use this part” then shows the part as the card will, to zoom in or
    out and move around; “Whole picture” goes back. Save works from either view. A folder's own picture opens in
    the card view. Dragging no longer scrolls the dialog, and the zoom slider has its own row so it isn't squeezed
    on a phone. Tests: crop_test (9 steps, with the whole view), and a finger-drag check at 390.
117. **The part of a folder's picture can be chosen again later (asked for):** the whole picture is now kept with
    the folder (imageSource: made smaller, at most 1600 across and about 650 KB, as WebP or JPEG) together with the
    part chosen (imageCrop: its middle, as fractions of the picture, and its zoom). Editing the folder opens the
    whole picture with the box where it was left. A part changed later is cut again from the whole picture, so
    nothing is lost by changing it several times. Left untouched, nothing is made again. Remove image takes both
    away. Only the folder's own copy keeps the whole picture: copies sent to Public or to the moderators still
    carry just the card's picture (shareable() is unchanged). A picture saved before this opens as its card shows
    it; once moved, it becomes the whole picture. When this browser's storage has no room for the whole picture,
    the part alone is saved and a message says so. Saved data that is broken is let go when read (a whole picture
    that isn't an image, or with no card picture) or brought back in range (a part outside the picture, a zoom
    over 4).
118. **Rotating and flipping a folder's picture (asked for):** three buttons under the picture: a quarter turn
    clockwise, flip left to right, and flip upside down. They work in both views, on a new picture or on a folder's
    own. The turn is exact (whole pixels move, none are resampled) and keeps transparency. The chosen part turns with
    the picture and keeps its size where it fits. Quick clicks all count, and Save right after a click keeps it. The
    whole picture is kept turned. Tests: crop_test now has 16 steps (reopening, a reload, Remove image, a 4000 ×
    2000 picture, a full browser storage, broken saved data, rotate and flips); folder_pic_test updated (the folder's
    whole picture shows when a wrong file is chosen; main now has more than four folders). materials_test and
    folders_test no longer match main (the Study materials page and New folder button were removed on purpose).
119. **Only moderators edit, for now (asked for):** Lessons, Teaching and the Problemset show their editing only to a
    moderator; everyone else watches, practises and suggests. The Individual tab stays each person's own to edit, and
    + Public still works. Someone who shared a folder can still take it down, and problem folders already made in a
    browser still show there. A copy of the site without accounts is as before. No database change: its rules
    already let only moderators change Curated. Test: moderators_edit_test (new).
120. **Moderators' edits reach everyone (asked for):** Lessons and Teaching show one copy, kept in the database (new
    table `site_workspaces`: run `schema.sql` again), instead of a copy in each browser. A moderator's change is
    saved there about a second later; two moderators' changes are put together (`js/merge.js`); one made offline
    is kept and sent later. The Problemset's class folders go out with Publish, without a GitHub sign-in, and the
    mock test uses them too. Older copies are kept to undo a mistake (supabase/README.md). A moderator whose browser
    has its own older version is asked once whether to use it for everyone; nobody's old copy is deleted. The whole
    picture behind a folder's picture stays in the browser that chose it. Still in one browser only: recordings
    added as files (the page says so). Tests: site_edits_test, merge_unit, site_check (new).
121. **Coding problems (asked for):** 60 new problems (1144–1203) in five class folders: NumPy, logistic regression,
    pandas, PyTorch and regression projects. Each page has an editor (CodeMirror, MIT, in `js/vendor/`), samples, and
    tests that say what went wrong; the Python runs in the visitor's browser (Pyodide) and can be stopped. Every
    reference solution passes its tests, every starter fails, and a list of typical mistakes for each problem is
    caught (`problems/code/check_all.mjs`). Statements that disagreed with themselves were corrected. PyTorch problems
    run on a small imitation (`problemset/coding/tinytorch.py`) that was not compared with real PyTorch. All are
    marked "Answer not checked yet" until a teacher approves them. A download of Python that stands still is started
    again (seen with six browsers at once). Format: problems/README.md. Tests: ide_test, code_pages_test (new).
122. **Python editor (asked for):** Problemset → Python editor (`problemset/?python`) runs any code, without a
    problem, in the same editor. It loads the packages the code imports (NumPy, pandas, SciPy, scikit-learn). The tests
    of the PyTorch problems no longer look inside the imitation of PyTorch, so they can run on another torch.
    Test: free_test (new).
123. **Real PyTorch (asked for):** PyTorch 2.13.0, compiled for the browser by mmtftr/pyodide-pytorch (unofficial;
    `js/vendor/torch/README.md`), replaces the small imitation in the 12 PyTorch problems and works in the Python
    editor and the regression projects. All 12 solutions pass on it and the known mistakes are still caught. The
    rules ("outside the layers, only change dtype or shape, sum, and round") are now checked while `forward` runs.
    Tried in Chrome only. Test: torch_page_test (new).
124. **Tabs that stay put, and smoother changes (asked for):** The site's tabs are at the same place on every page and
    from the first moment a page is drawn. Before, the palette and account buttons arrived after them and pushed
    them aside on each page load, Lessons spaced them wider, and coding problems had a wider header. A page with a
    scrollbar no longer moves them, and a phone's tab strip stays where it was scrolled. In the Model builder, the
    Block, Code, Data and Train tabs no longer jump when Code is opened: its panel has one width for all four
    (up to 440px; Code had up to 520px), with the labels over the content and the toolbar's line level with theirs.
    The line under the current tab slides to the next one, and pages and panels fade; browsers without page
    transitions just open the page, and "reduce motion" turns it all off. Tests: tabs on every frame, tabs at seven
    widths, panel_test (new).
125. **Coding problems in mock tests, a form to write them, and the Model builder's tab (asked for):** A mock test can
    have coding problems, with the editor in the test: Run tries the samples, every test runs at the end, and each one
    that passes counts. They count three times as long as others of the same difficulty, and "Kind of problem" leaves
    them out or takes only them. The printed test and its answer key have them too. A new problem can be a coding
    problem: starter code, solution, and tests given as inputs or as Python, tried in the browser before it is saved;
    an unfinished one is kept. A teacher can also change the code of the bank's problems, and deleting one removes its
    files. A test made from a folder has the problems written in this browser (it left them out as "no longer in the
    bank"). The Model builder opens on the tab last used. The Individual tab already started empty (the note
    about that was out of date). Tests: coding_mock_test, coding_form_test, coding_teacher_test, link_test,
    tab_ind_test, checks_unit (new).
126. **Networks to implement (asked for):** The Model builder has a fourth kind of challenge, "Implement it": 18 networks
    to build from their description, from softmax regression to LeNet-5, residual blocks, Inception, DCGAN and a small
    U-Net. They can be built with blocks or written as PyTorch in the Code tab, which checks against the challenge
    while one is open. Every layer is checked, and the first one that differs is named (with its line, in code). Other ways
    to build the same network are accepted where there is a common one, such as a 5×5 convolution for LeNet's C5; harmless changes of
    order, such as pooling before ReLU, are not. Also fixed: the Code tab refused the builder's own code for a model
    with a Reshape block; putting code in the workspace gave the Input the dataset's shape even when the code was
    written for another; the challenge card covered the model when there was room beside it. Tests: chal_unit,
    build_chal_test (new).

## Ideas for bigger or visible changes (not made)

- Data files in the form for coding problems: a problem that reads a table still needs its files put in the repository.

- Fix the backslash-in-docstring bug in Manim Teaching's `app/lecture_io.py` export (see change 1), then copy
  the fixed file into `manim-teaching/`.
- The Lessons tab loads Tailwind from `cdn.tailwindcss.com`, which warns in the console that it is not meant for
  production, and makes the page depend on that site being up. Building the CSS once with the Tailwind CLI and
  committing it would fix both, but must be checked carefully so nothing looks different.
- The browser test suites (Lessons, folders, player, Teacher page, Problemset) live outside the repository.
  Moving them into it, with a small script to run them, would let anyone run them before a merge.
- The Lessons tab and the Problemset tab now keep saved data they can't read aside (`prep.workspace.v1.unreadable`,
  `prep.problemset.v1.unreadable`), but nothing shows it. A small notice ("Some saved items couldn't be read; a
  copy was kept"), with a way to download that copy, would let someone recover it without the browser's tools.
- The Model builder's code checker (js/builder/pycheck.js) treats Python floats as plain numbers, so a size
  written with / (`nn.Linear(784, 784 / 2)`, which is 392.0 in Python) passes, though PyTorch refuses it.
  Keeping floats apart (a small wrapper for float values, read by num() and refused by intArg() with "use //
  or int()") would catch this common mistake, but it touches every place the checker reads a number, so it
  wants its own set of checker tests first.
- Deleting an account from Settings: a `delete_my_account()` database function (security definer, removing the
  auth user, whose profile and shared folders go with it) and a confirm in Settings.
