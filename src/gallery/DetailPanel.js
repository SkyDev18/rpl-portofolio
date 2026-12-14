/** Thin DOM wrapper for the project detail panel (title, category, description, technologies, optional status). */
export class DetailPanel {
  constructor(root = document) {
    const $ = (id) => root.getElementById(id);
    this.el = $('project-panel');
    this.category = $('project-category');
    this.title = $('project-title');
    this.description = $('project-description');
    this.technologies = $('technology-list');
    this.status = $('project-status');
    this.isOpen = false;
  }

  open(project) {
    this.category.textContent = project.category || 'PROJECT';
    this.title.textContent = project.title || 'Untitled';
    this.description.textContent = project.description || '';
    this.description.hidden = !project.description;

    this.technologies.replaceChildren();
    for (const t of project.technologies || []) {
      const chip = document.createElement('span');
      chip.className = 'technology-chip';
      chip.textContent = t;
      this.technologies.append(chip);
    }
    this.technologies.hidden = !(project.technologies || []).length;

    this.status.textContent = project.status ? `STATUS · ${project.status}` : '';
    this.status.hidden = !project.status; // status is optional

    this.el.classList.add('panel-visible');
    this.el.setAttribute('aria-hidden', 'false');
    this.isOpen = true;
  }

  close() {
    this.el.classList.remove('panel-visible');
    this.el.setAttribute('aria-hidden', 'true');
    this.isOpen = false;
  }
}
