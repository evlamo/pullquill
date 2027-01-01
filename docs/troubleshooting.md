# Troubleshooting

Before you try anything drastic, go to the **Shelf** and press **Back up**. Never clear your browser's data to fix a problem without a backup, because that deletes your work.

## My file won't open

Your shelf is never changed by a file that fails. The message says what is wrong. The usual causes:

| What you have | What to do |
|---|---|
| PDF | Export Word (`.docx`) or EPUB from the program you write in. |
| Old Word file, `.doc` | In Word, choose Save As and pick `.docx`. |
| RTF | Open it in Word and save it as `.docx`. |
| Pages | Choose File, Export To, then Word or EPUB. |
| Scrivener project | Choose Compile and pick Word (`.docx`) or EPUB. |
| Vellum project | Choose Generate Ebooks and open the EPUB it makes. |
| OpenDocument, `.odt` | Save it as Word (`.docx`) from the same program. |
| Kindle file or `.acsm` | Export an EPUB or Word file from the program you write in. |
| Locked Word file | Remove the password in Word, save, and open it again. |
| Over 50 MB | Export a version without pictures. |
| "This file is damaged" | Save or export it again. If it still fails, try the other format. |

If a chapter is missing or headings look wrong, open a Word file instead of an EPUB, or the other way round. One often reads better than the other.

**"Not in this EPUB’s file list."** The reading order or contents point to something missing from the list. Check the named reference against your original. Other chapters can still open. If the export leaves no reference to a chapter, Pullquill cannot tell it is missing.

## My words look wrong

- **A quotation mark was added.** You marked part of a speech. Press **Without the added mark** under the line.
- **It asks "Is all of this spoken?"** The marks could be read two ways. Choose **Add quotation marks** or **Keep as printed**.
- **A pasted line says "Not in your book".** It differs from the manuscript by more than spacing or the style of its quotation marks. It may come from an older draft.
- **A line says "Changed in the new edition".** Its words are gone from the text you opened. Find the new wording and mark it.
- **One word is in different lettering.** The look has no letter for it, so it uses Literata. Try another look if it bothers you.

## No line is flagged as late

Press the book's title and look at **This file is**. Late lines are only flagged when it says **The whole book**. If you opened one chapter, there is no way to know.

A line you retyped or pasted in your own words keeps the place it had in the book, so it is still asked about. A line that was never found in the book has no place, and can't be flagged.

## Video

**"This browser can't make video."** Open Pullquill in current Chrome or Edge on a computer. Safari 26 should work, but that is not tested. Carousels and graphics work in the browser you have.

**The file ends in `.webm`.** Your browser can't make MP4. Some apps refuse WebM. Make the video again in Chrome or Edge on a computer.

**There is no sound.** That is on purpose. Add a sound in the app where you post.

**The contrast looks a little different after upload.** Videos made on a Mac came out in full-range color, which some players and upload sites show slightly darker or lighter. There is no setting for it. [What was checked](reference.md#what-was-checked-in-the-video-files) has the details.

**It is slow.** Every frame is drawn on your device, so an older computer takes longer. Close other tabs, and keep the Pullquill tab in front.

**"This would run over 60 seconds."** Use a shorter line, choose a faster pace, or make a carousel from it.

**The posting app covers the words.** Set **Place on the screen** to **Middle**, and turn on **Show app buttons** in Pieces to see roughly what gets covered. Apps differ and change their layout.

## Downloads

**Nothing seems to happen.** Pullquill hands the file to the browser and can't see whether it arrived. Look in your downloads folder, and check whether the browser is asking for permission to download. **Save again** on the finished note saves the file once more.

**On a phone the share sheet did not open.** Press **Save the file** instead.

**"X of Y made."** Some posts could not be made. The note gives the reason for each. Fix them, or press **Try those again**.

**"The words on screen don't match your book, so nothing was saved."** The last check before saving found a difference. Remove the line and mark it again. If it happens twice with the same line, please report it, because it should not.

## My work is gone

Before updating, back up and close other Pullquill tabs. Version 1.1.1 can overwrite a setting or remove files needed for Undo. If a file is missing, open the book and add it again.

Work is kept per browser, per device and per address. Check these first:

1. Are you in the same browser as before, and not in a private window?
2. Are you at the same address? A copy running on your own computer and the web version keep separate shelves.
3. Did a book just disappear? Press **Undo**.
4. Did you, or a cleaning program, clear the browser's data? Then the work is gone from this browser, and only a backup can bring it back.
5. Do you use Safari, or any browser on an iPhone or iPad? They may clear a site's work by themselves. [WebKit writes](https://webkit.org/tracking-prevention/) that it deletes what a site's scripts stored "after 7 days of no user interaction with the website". Sites on the home screen are exempt. We have not tried this. If you work there, back up after every sitting.

**"This browser did not keep the manuscript."** The marks and captions are there, but the text was never stored or was removed. Press the book's title and add the file again.

**"This browser won't let Pullquill save."** Keep this tab open and press **Back up now**. Check the download and any missing files. If no backup was made, check browser storage and try again before closing.

**"This browser's storage is full."** The warning stays until everything on the screen is stored. Press **Back up now** first, and keep the tab open. Then free some disk space. Pullquill tries again with your next change.

**"Pullquill could not save the repairs."** This tab shows the repaired shelf. Press **Back up now** before freeing space. The stored shelf waits until all the repairs fit. For the list in this tab, look under **Backup** for **Repairs on opening**.

**"Pullquill could not read your shelf."** This does not mean your books are gone. Check browser storage before closing the tab. A backup cannot include books the browser won't let Pullquill read.

## Backups that won't restore

Check the date before pressing **Restore backup** to replace newer posts and captions. Use **Undo** in the note before another edit or reload. If the question returns, the shelf may have changed in another tab.

- **"The manuscript of … is not whole in this backup"** or **"is not in this backup."** The other books in the backup are restored. If the note says that your copy here was not changed, there is nothing to do. Otherwise the marks and captions of the named book come back. Open the book and add its file again.
- **"Could not be matched."** Check the titles in the question. A post added at the end was in the backup but not on the list for its set. A line kept as marked still has the words you marked, not the words at that spot in this copy of the book.
- **"This backup is not complete."** Keep the tab open. Check `READ-ME.txt` for what is missing and keep your own copies. If storage was blocked, the file may contain only work from this tab.
- **Cover missing or not whole.** The picture is absent or could not be read. A readable cover here stays. Otherwise add it again in **Details**.
- **"Part of this backup is damaged"** or **"This backup is damaged, so it was not restored."** The list of your records in the file is not what Pullquill wrote. Nothing was changed. Copy the file again from where you kept it, or use an older backup.
- **"This browser's storage is full, so the backup was not restored."** Nothing was changed. Free some disk space, then try again.
- **"The set you download has a different use."** You chose the ZIP of posts. The backup's name begins with `pullquill-backup-`.
- **"This backup came from a newer version of Pullquill."** Reload the page to update, then try again.
- **"This is not a ZIP file, or it is damaged."** Some computers unpack ZIP files as they arrive. Look for the original file, or copy the backup again from where you kept it.

## It doesn't work offline

The page has to load once with the internet on before it can work without it. Open it, wait a moment, then switch the internet off. A private window can't keep it.

When a new version is ready, Pullquill shows **Use it now**. It never switches while a file is being made.

## "This screen stopped working"

Recent changes may not be saved. Press **Back up** and check the file before you reload. If it happens again, please report it.

## Reporting a problem

[Open an issue](https://github.com/evlamo/pullquill/issues) with your browser and its version, whether you are on a computer or a phone, what you pressed, and the exact message.

Issues are public. Please don't attach your manuscript or a backup, since a backup holds the whole text. A made up paragraph that shows the same problem is ideal. For anything that could expose somebody's work, follow [SECURITY.md](../SECURITY.md).
