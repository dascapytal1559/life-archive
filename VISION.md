# Vision

Life archive exists so that one person can keep their life in one coherent structure on a computer they own, and make sense of it the way a doctor reads a patient's record or a founder reads a company's books.
We expect everyone to have an always-on computer whose upkeep is run by an AI they talk to; once that is cheap, people will organise their own data, and most of the work on it (logging, reading journals, searching messages and photos, filing) will be done by a private model on that computer, with more powerful models let in by the owner's choice.
Life archive aims to be the foundation that data is organised on: a lean core and SDK with a robust contract, a default interface good enough to use as it comes, and modules for each part of a life.
It serves one person who chooses to categorise their life and works with it through AI.
It owns one thing: the structure a life's data is kept in, and the contract everything else builds on.

## The data stays with its owner

Everything lives in SQLite databases in one folder on the owner's computer, outside the code; nothing depends on a service that holds it for them.
A model sees only what the owner lets it see: every agent holds a key of its own with its own grants.
The most private things, messages with other people and the pictures in a photo library, stay out of every cloud model unless the owner approves a specific read, and each read of a message is logged with the owner's reason.
Today agents do the work through the archive's MCP door; a private model on the same computer doing the everyday logging, parsing and searching on its own is where it is headed.

## A lean core with a robust contract

The core is deliberately small: one server, the calendar every part writes into, the console it is shown in, the agents' door and the privacy policy.
Everything else is a module, and a module reaches the core only through the SDK.
The SDK is versioned; a module written for another major version is refused with a plain message rather than left half-working.
Modules keep their data in databases of their own and write their events into the core's calendar, so adding or removing one is clean.
Something moves into the core only when modules cannot do it through the contract.

## First drafts, not final answers

The project ships first drafts of what a life archive needs: the database layout, the module system, the console and how data is drawn, and a few modules of its own.
Each is meant to be used as it comes, changed, or replaced.
An owner may leave the archive as it is, add modules of their own, or fork it; a module from elsewhere is added the same way as one of ours.
The console is one view on the data, not the data; other views may sit beside it.

## Worked through AI

The archive assumes its owner talks to it through agents more than they click through it.
Setting it up, adding a module, importing an export and changing people are written for an agent to carry out.
Its documents are written for agents as much as for people, and an agent's first call says what the archive holds and what that agent may do.

## Scope

Life archive is a foundation and a few first modules, not a hosted service and not an app for people who do not want to work with an agent.
It keeps one person's archive; sharing between people belongs to other systems.
The repository holds code and made-up data only; everything personal stays in the owner's folder.

A change aligns when it keeps the owner's data on their computer and under their control, makes the contract more robust, keeps the core lean, makes a module easier to write, add or remove, or makes the archive easier for an agent to work with.
A change should be resisted when it moves data to a service the owner does not run, lets a model see more than it was granted, grows the core with what a module could do, breaks the contract without a new major version, or assumes an owner who will not work through AI.
