# me-stack

A personal workflow stack for Claude Code that makes an agent go deep first and verify its work. It is forked from pstack and improves through the owner's corrections and the agent's own observations.

## Language

**Stack**:
The whole set of skills, agents and behaviors the owner installs to work in this style.
_Avoid_: Plugin (that is the packaging, not the concept), framework

**Owner**:
The one person who uses and maintains the stack.
_Avoid_: User, customer

**Mode**:
The working style that routes every non-trivial task through a playbook and the principles. Named `me-mode`.
_Avoid_: Persona, profile

**Playbook**:
An ordered list of steps for one kind of task, such as fixing a bug or opening a pull request. The mode copies a playbook's steps into its plan before it works.
_Avoid_: Workflow, recipe, template

**Principle**:
A single rule of engineering judgment that the mode names when it shapes a decision.
_Avoid_: Guideline, best practice

**Role**:
The part a subagent plays in a task, such as judge, runner or explorer. A role decides how much reasoning the subagent gets.
_Avoid_: Persona

**Arena**:
A bakeoff where several runners attempt the same brief and a judge keeps the best result and grafts in the best parts of the others.
_Avoid_: Tournament, competition

**Panel**:
A group of independent reviewers or runners who look at the same thing. Agreement across a panel is strong evidence.
_Avoid_: Committee, jury

## Improving the stack

**Feedback**:
A problem the owner reports about the stack.
_Avoid_: Complaint, bug report

**Self-feedback**:
A problem the agent notices about the stack in its own session and hands over for the owner to judge.
_Avoid_: Auto-fix, self-improvement

**Lesson**:
One distinct thing worth changing in the stack. Each lesson is recorded on its own.
_Avoid_: Takeaway, insight
