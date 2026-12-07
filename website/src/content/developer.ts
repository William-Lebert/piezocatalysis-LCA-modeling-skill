import type { Pair } from '../lib/site';

type Topic = { title: Pair; detail: Pair };
export interface TeamMember {
  slug: string;
  name: string;
  initials: string;
  projectRole: Pair;
  role: Pair;
  about: readonly [Pair, ...Pair[]];
  profiles?: readonly { name: string; handle: string; href: string }[];
  interests?: readonly { category: Pair; topics: readonly Topic[] }[];
  framework?: { scales: readonly Topic[]; crossCutting: Pair; caption: Pair };
  software?: Pair;
}

const projectLead: TeamMember = {
  slug: 'xiaoyu-pu',
  initials: 'XP',
  projectRole: ['Project lead', '项目主导人'],
  name: 'Xiaoyu Pu',
  role: ['Researcher & Open-source Developer', '科研人员 · 开源开发者'],
  profiles: [
    { name: 'GitHub', handle: 'William-Lebert', href: 'https://github.com/William-Lebert' },
    { name: 'ORCID', handle: '0009-0002-3687-7560', href: 'https://orcid.org/0009-0002-3687-7560' },
  ],
  about: [
    [
      'Xiaoyu Pu is a research-oriented open-source developer with interests in environmental science, functional materials and scientific computing.',
      'Xiaoyu Pu 关注环境科学、功能材料与科学计算的交叉领域，探索科学研究与开源技术的融合。',
    ],
    [
      'These interests connect piezocatalysis and environmental remediation with questions at different scales. First-principles calculations offer a way to study electronic structure, finite element simulations describe physical fields, and life cycle assessment examines environmental impacts across a system.',
      '这些兴趣从压电催化与环境污染治理延伸到不同尺度的科学问题。第一性原理计算用于探讨电子结构，有限元模拟用于描述物理场，生命周期评价则从系统层面考察环境影响。',
    ],
    [
      'In research software, the focus is on how AI and open-source tools can make scientific workflows easier to document, standardize, automate and reproduce. Scientific rigor, open science and sustainability guide these interests.',
      '在科研软件方面，关注人工智能与开源工具如何支持科学工作流的记录、标准化与自动化，重视科学严谨性、开放科学、可复现研究与可持续性。',
    ],
  ],
  interests: [
    {
      category: ['Materials & Environmental Science', '功能材料与环境科学'],
      topics: [
        {
          title: ['Piezocatalysis & Piezo-photocatalysis', '压电催化与压电光催化'],
          detail: [
            'Piezoelectric polarization, photogenerated charge carriers, charge separation and transport, coupled-field catalytic mechanisms, and energy conversion.',
            '压电极化、光生载流子、电荷分离与迁移、多场耦合催化机制及能量转换。',
          ],
        },
        {
          title: ['Environmental Functional Materials', '环境功能材料'],
          detail: [
            'Functional material design, structure–property relationships, interface regulation, and environmental applications.',
            '功能材料设计、结构与性能关系、界面调控及环境应用。',
          ],
        },
        {
          title: ['Environmental Pollution Remediation', '环境污染治理'],
          detail: [
            'Pollutant removal and transformation, catalytic oxidation processes, reaction mechanisms, and environmental remediation technologies.',
            '污染物去除与转化、催化氧化过程、反应机制及环境修复技术。',
          ],
        },
      ],
    },
    {
      category: ['Scientific Computing & Multiscale Simulation', '科学计算与多尺度模拟'],
      topics: [
        {
          title: ['First-principles Calculations (DFT)', '第一性原理计算（DFT）'],
          detail: [
            'First-principles methods, particularly density functional theory, with interests in electronic structure, band characteristics, interfacial properties, charge transfer, and microscopic reaction mechanisms.',
            '关注以密度泛函理论为代表的第一性原理方法，以及电子结构、能带特征、界面性质、电荷转移与微观反应机制。',
          ],
        },
        {
          title: ['Finite Element & Multiphysics Simulation', '有限元与多物理场模拟'],
          detail: [
            'Coupled mechanical, electrical, and other physical fields, numerical modeling, and analysis of physical processes.',
            '力学、电学及其他物理场之间的耦合行为、数值建模与物理过程分析。',
          ],
        },
      ],
    },
    {
      category: ['Environmental Systems & Sustainability Assessment', '环境系统与可持续性评价'],
      topics: [
        {
          title: ['Life Cycle Assessment (LCA)', '生命周期评价（LCA）'],
          detail: [
            'Life cycle inventories, environmental impact assessment, system boundary modeling, scenario analysis, uncertainty, and sustainability assessment.',
            '生命周期清单、环境影响评价、系统边界建模、情景分析、不确定性与可持续性评价。',
          ],
        },
      ],
    },
    {
      category: ['Digital Science & Open Source', '数字科研与开源技术'],
      topics: [
        {
          title: ['Research Software & Artificial Intelligence', '科研软件与人工智能'],
          detail: [
            'AI agents for research, scientific computing tools, intelligent research workflows, open-source software engineering, and reproducible research.',
            '科研智能体、科学计算工具、智能化科研工作流、开源软件工程与可复现研究。',
          ],
        },
      ],
    },
  ],
  framework: {
    scales: [
      {
        title: ['Microscopic mechanisms', '微观机制'],
        detail: ['First-principles calculations (DFT)', '第一性原理计算（DFT）'],
      },
      {
        title: ['Physical processes', '物理过程'],
        detail: ['Finite element and multiphysics simulation', '有限元与多物理场模拟'],
      },
      {
        title: ['Material functions & environmental applications', '材料功能与环境应用'],
        detail: [
          'Piezocatalysis, piezo-photocatalysis, functional materials and pollution remediation',
          '压电催化、压电光催化、环境功能材料与污染治理',
        ],
      },
      {
        title: ['System-level assessment', '系统评价'],
        detail: ['Life cycle assessment (LCA)', '生命周期评价（LCA）'],
      },
    ],
    crossCutting: ['Research software and AI', '科研软件与人工智能'],
    caption: [
      'This framework illustrates conceptual relationships among research interests. It does not represent an established or validated coupled multiscale model.',
      '该框架展示不同研究兴趣之间的概念性联系，不代表已经建立或验证的多尺度耦合模型。',
    ],
  },
  software: [
    'An open-source research modeling tool for the life cycle assessment of piezocatalytic, photocatalytic, and piezo-photocatalytic systems, designed to support transparent, standardized, and reproducible research workflows.',
    '面向压电催化、光催化及压电光催化体系的生命周期评价开源科研建模工具，旨在支持透明、规范且可复现的科研工作流。',
  ],
};

export const teamMembers: readonly TeamMember[] = [projectLead];
